create or replace function public.partner_submit_hotel_application(p_name text,p_address text,p_city text,p_locality text,p_pincode text,p_contact_name text,p_phone text)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid();v_slug text;v_hotel uuid;
begin
 if v_user is null then raise exception 'Authentication required' using errcode='42501';end if;
 if length(btrim(coalesce(p_name,'')))<3 or length(btrim(coalesce(p_address,'')))<8 or length(btrim(coalesce(p_city,'')))<2 or length(btrim(coalesce(p_contact_name,'')))<2 or btrim(coalesce(p_phone,'')) !~ '^[6-9][0-9]{9}$' or (coalesce(p_pincode,'')<>'' and p_pincode !~ '^[0-9]{6}$') then raise exception 'Invalid partner application details' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended(v_user::text,0));
 if exists(select 1 from public.hotels h where h.owner_user_id=v_user and h.status in ('draft','pending_review','approved','suspended')) then raise exception 'An active property application already exists for this account' using errcode='23505';end if;
 update public.profiles set phone=btrim(p_phone),display_name=btrim(p_contact_name),updated_at=now() where id=v_user;
 v_slug:=left(regexp_replace(lower(btrim(p_name)),'[^a-z0-9]+','-','g'),48)||'-'||substr(replace(gen_random_uuid()::text,'-',''),1,8);
 insert into public.hotels(owner_user_id,name,slug,address,locality,city,state,pincode,status,management_model,description)
 values(v_user,btrim(p_name),v_slug,btrim(p_address),nullif(btrim(coalesce(p_locality,'')),''),btrim(p_city),'Maharashtra',nullif(btrim(coalesce(p_pincode,'')),''),'pending_review','marketplace','Submitted through the FIXMYSTAY partner onboarding form.') returning id into v_hotel;
 return v_hotel;
end $$;
revoke all on function public.partner_submit_hotel_application(text,text,text,text,text,text,text) from public,anon;
grant execute on function public.partner_submit_hotel_application(text,text,text,text,text,text,text) to authenticated;
create table if not exists public.partner_onboarding_status_events(id uuid primary key default gen_random_uuid(),hotel_id uuid not null references public.hotels(id) on delete cascade,owner_user_id uuid not null references auth.users(id) on delete cascade,from_status text,to_status text not null,notification_id uuid references public.user_notifications(id) on delete set null,created_at timestamptz not null default now());
create index if not exists partner_onboarding_status_events_hotel_created_idx on public.partner_onboarding_status_events(hotel_id,created_at desc);
alter table public.partner_onboarding_status_events enable row level security;
revoke all on public.partner_onboarding_status_events from anon,authenticated;
create or replace function public.notify_partner_onboarding_status_change()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_notification uuid;v_title text;v_body text;
begin
 if new.status is not distinct from old.status then return new;end if;
 if new.status not in ('approved','rejected','suspended','pending_review') then return new;end if;
 if new.status='approved' then v_title:='Your FIXMYSTAY property is approved';v_body:='Congratulations! '||new.name||' has passed the FIXMYSTAY property approval process. Your partner listing is now approved. Sign in to complete any remaining operational setup.';
 elsif new.status='rejected' then v_title:='Action required for your FIXMYSTAY application';v_body:='Your property application for '||new.name||' needs changes before it can be approved. Review note: '||coalesce(new.partner_review_note,'Please contact FIXMYSTAY support for the next steps.');
 elsif new.status='suspended' then v_title:='Your FIXMYSTAY property is temporarily suspended';v_body:='The listing for '||new.name||' has been suspended. Please contact FIXMYSTAY support for assistance.';
 else v_title:='Your FIXMYSTAY application is under review';v_body:='Your property application for '||new.name||' is now pending review. We will notify you when the review status changes.';end if;
 insert into public.partner_onboarding_status_events(hotel_id,owner_user_id,from_status,to_status) values(new.id,new.owner_user_id,old.status::text,new.status::text);
 if not exists(select 1 from public.user_notification_preferences p where p.user_id=new.owner_user_id and p.in_app_enabled=false) then
  insert into public.user_notifications(user_id,notification_type,title,body) values(new.owner_user_id,'partner_onboarding',v_title,v_body) returning id into v_notification;
  update public.partner_onboarding_status_events set notification_id=v_notification where hotel_id=new.id and owner_user_id=new.owner_user_id and to_status=new.status::text and notification_id is null;
 end if;return new;
end $$;
drop trigger if exists hotels_partner_onboarding_status_notify on public.hotels;
create trigger hotels_partner_onboarding_status_notify after update of status on public.hotels for each row execute function public.notify_partner_onboarding_status_change();
create or replace function public.admin_get_partner_onboarding_overview()
returns table(hotel_id uuid,hotel_name text,city text,owner_user_id uuid,owner_name text,owner_phone text,property_status text,required_kyc_approved integer,required_kyc_missing text[],pending_kyc integer,active_categories integer,active_rooms integer,active_rate_plans integer,photo_count integer,progress_percent integer,onboarding_stage text,submitted_at timestamptz,review_note text)
language plpgsql stable security definer set search_path=''
as $$
begin
 if auth.uid() is null or not exists(select 1 from public.user_roles r where r.user_id=auth.uid() and r.role='super_admin' and r.hotel_id is null) then raise exception 'Super Admin access required' using errcode='42501';end if;
 return query with doc as (
  select d.hotel_id,count(distinct d.document_type) filter(where d.verification_status='approved' and d.document_type in ('business_registration','owner_identity','address_proof'))::integer approved,count(*) filter(where d.verification_status='pending')::integer pending,
  array(select required_type from unnest(array['business_registration','owner_identity','address_proof']) required_type where not exists(select 1 from public.hotel_kyc_documents x where x.hotel_id=d.hotel_id and x.document_type=required_type and x.verification_status='approved')) missing from public.hotel_kyc_documents d group by d.hotel_id
 ), inventory as (select h.id hotel_id,(select count(*)::integer from public.room_categories c where c.hotel_id=h.id and c.active) categories,(select count(*)::integer from public.rooms r where r.hotel_id=h.id and r.active) rooms,(select count(*)::integer from public.rate_plans p where p.hotel_id=h.id and p.active) rates,(select count(*)::integer from public.hotel_photos ph where ph.hotel_id=h.id) photos from public.hotels h)
 select h.id,h.name,h.city,h.owner_user_id,coalesce(p.display_name,'Partner'),p.phone,h.status::text,coalesce(d.approved,0),coalesce(d.missing,array['business_registration','owner_identity','address_proof']),coalesce(d.pending,0),i.categories,i.rooms,i.rates,i.photos,
 least(100,round((coalesce(d.approved,0)+least(i.categories,1)+least(i.rooms,1)+least(i.rates,1)+least(i.photos,1))::numeric/7*100)::integer),
 case when h.status='approved' then 'live' when h.status='rejected' then 'rejected' when h.status='suspended' then 'suspended' when coalesce(d.approved,0)<3 then 'documents_pending' when i.categories=0 or i.rooms=0 or i.rates=0 or i.photos=0 then 'setup_incomplete' else 'ready_for_review' end,h.created_at,h.partner_review_note
 from public.hotels h left join public.profiles p on p.id=h.owner_user_id left join doc d on d.hotel_id=h.id left join inventory i on i.hotel_id=h.id order by h.created_at desc;
end $$;
revoke all on function public.admin_get_partner_onboarding_overview() from public,anon;
grant execute on function public.admin_get_partner_onboarding_overview() to authenticated;