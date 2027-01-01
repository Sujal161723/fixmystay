-- Ensure the admin pipeline and review actions use the newest uploaded KYC version only.
create or replace function public.admin_get_partner_onboarding_overview()
returns table(
 hotel_id uuid, hotel_name text, city text, owner_user_id uuid, owner_name text, owner_phone text,
 property_status text, required_kyc_approved integer, required_kyc_missing text[], pending_kyc integer,
 active_categories integer, active_rooms integer, active_rate_plans integer, photo_count integer,
 progress_percent integer, onboarding_stage text, submitted_at timestamptz, review_note text
)
language plpgsql
stable security definer
set search_path = ''
as $function$
begin
 if auth.uid() is null or not exists(
  select 1 from public.user_roles r where r.user_id=auth.uid() and r.role='super_admin' and r.hotel_id is null
 ) then raise exception 'Super Admin access required' using errcode='42501'; end if;

 return query
 with latest_docs as (
  select distinct on (d.hotel_id,d.document_type)
   d.hotel_id,d.document_type,d.verification_status
  from public.hotel_kyc_documents d
  order by d.hotel_id,d.document_type,d.created_at desc,d.id desc
 ), doc as (
  select ld.hotel_id,
   count(*) filter(where ld.verification_status='approved' and ld.document_type in ('business_registration','owner_identity','address_proof'))::integer approved,
   count(*) filter(where ld.verification_status='pending')::integer pending,
   array(
    select required_type
    from unnest(array['business_registration','owner_identity','address_proof']) required_type
    where not exists(
     select 1 from latest_docs x
     where x.hotel_id=ld.hotel_id and x.document_type=required_type and x.verification_status='approved'
    )
   ) missing
  from latest_docs ld group by ld.hotel_id
 ), inventory as (
  select h.id hotel_id,
   (select count(*)::integer from public.room_categories c where c.hotel_id=h.id and c.active) categories,
   (select count(*)::integer from public.rooms r where r.hotel_id=h.id and r.active) rooms,
   (select count(*)::integer from public.rate_plans p where p.hotel_id=h.id and p.active) rates,
   (select count(*)::integer from public.hotel_photos ph where ph.hotel_id=h.id) photos
  from public.hotels h
 )
 select h.id,h.name,h.city,h.owner_user_id,coalesce(p.display_name,'Partner'),p.phone,h.status::text,
  coalesce(d.approved,0),coalesce(d.missing,array['business_registration','owner_identity','address_proof']),
  coalesce(d.pending,0),i.categories,i.rooms,i.rates,i.photos,
  least(100,round((coalesce(d.approved,0)+least(i.categories,1)+least(i.rooms,1)+least(i.rates,1)+least(i.photos,1))::numeric/7*100)::integer),
  case when h.status='approved' then 'live'
   when h.status='rejected' then 'rejected'
   when h.status='suspended' then 'suspended'
   when coalesce(d.approved,0)<3 then 'documents_pending'
   when i.categories=0 or i.rooms=0 or i.rates=0 or i.photos=0 then 'setup_incomplete'
   else 'ready_for_review' end,
  h.created_at,h.partner_review_note
 from public.hotels h
 left join public.profiles p on p.id=h.owner_user_id
 left join doc d on d.hotel_id=h.id
 left join inventory i on i.hotel_id=h.id
 order by h.created_at desc;
end;
$function$;

create or replace function public.admin_review_hotel_kyc_document(
 p_document_id uuid,p_status text,p_review_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
 v_actor uuid := (select auth.uid());
 v_document public.hotel_kyc_documents%rowtype;
 v_note text;
begin
 if v_actor is null or not exists(
  select 1 from public.user_roles ur
  where ur.user_id=v_actor and ur.role::text='super_admin' and ur.hotel_id is null
 ) then raise exception 'Super Admin access required' using errcode='42501'; end if;

 if p_status not in ('approved','rejected','on_hold') then
  raise exception 'Invalid KYC review status' using errcode='22023';
 end if;

 v_note:=nullif(left(trim(coalesce(p_review_note,'')),500),'');
 if p_status='rejected' and length(coalesce(v_note,''))<5 then
  raise exception 'A rejection reason of at least 5 characters is required' using errcode='22023';
 end if;

 -- Lock the hotel row first; the KYC metadata FK prevents concurrent document inserts
 -- for this hotel while the latest-version check and review are in progress.
 perform 1 from public.hotels h
 where h.id=(select d.hotel_id from public.hotel_kyc_documents d where d.id=p_document_id)
 for update;
 if not found then raise exception 'KYC document not found' using errcode='P0002'; end if;

 select * into v_document from public.hotel_kyc_documents d
 where d.id=p_document_id for update;
 if not found then raise exception 'KYC document not found' using errcode='P0002'; end if;
 if v_document.verification_status<>'pending' then
  raise exception 'Only pending KYC documents can be reviewed' using errcode='22023';
 end if;
 if exists(
  select 1 from public.hotel_kyc_documents newer
  where newer.hotel_id=v_document.hotel_id
    and newer.document_type=v_document.document_type
    and (newer.created_at,newer.id)>(v_document.created_at,v_document.id)
 ) then
  raise exception 'This document has been superseded. Review the latest upload instead' using errcode='22023';
 end if;

 update public.hotel_kyc_documents
 set verification_status=p_status,review_note=v_note,
     reviewed_by=v_actor,reviewed_at=now(),updated_at=now()
 where id=p_document_id;

 insert into public.admin_audit_logs(actor_user_id,action,entity_type,entity_id,details)
 values(v_actor,'hotel_kyc_reviewed','hotel_kyc_document',p_document_id,
  jsonb_build_object('status',p_status,'review_note',v_note));
end;
$function$;

revoke all on function public.admin_review_hotel_kyc_document(uuid,text,text) from public,anon;
grant execute on function public.admin_review_hotel_kyc_document(uuid,text,text) to authenticated;
