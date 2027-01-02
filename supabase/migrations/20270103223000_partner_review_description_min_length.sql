-- Require a meaningful property description at partner review submission, matching go-live validation.
create or replace function public.partner_submit_property_for_review(p_hotel_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user uuid := auth.uid();
  v_hotel public.hotels%rowtype;
  v_type text;
  v_latest_status text;
begin
  if v_user is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select h.* into v_hotel
    from public.hotels h
   where h.id = p_hotel_id
     and (
       h.owner_user_id = v_user
       or exists (
         select 1 from public.user_roles ur
          where ur.user_id = v_user
            and ur.hotel_id = h.id
            and ur.role = 'hotel_owner'::public.app_role
       )
     )
   for update;

  if not found then
    raise exception 'Property owner access required' using errcode = '42501';
  end if;

  if v_hotel.status not in ('draft', 'rejected') then
    raise exception 'Only draft or rejected properties can be submitted for review' using errcode = '22023';
  end if;

  if length(btrim(coalesce(v_hotel.name, ''))) < 3
    or length(btrim(coalesce(v_hotel.address, ''))) < 8
    or length(btrim(coalesce(v_hotel.city, ''))) < 2
    or length(btrim(coalesce(v_hotel.description, ''))) < 10
  then
    raise exception 'Complete property name, address, city and a description of at least 10 characters before submission' using errcode = '22023';
  end if;

  foreach v_type in array array['business_registration', 'owner_identity', 'address_proof']
  loop
    select d.verification_status into v_latest_status
      from public.hotel_kyc_documents d
     where d.hotel_id = p_hotel_id
       and d.document_type = v_type
     order by d.created_at desc, d.id desc
     limit 1;

    if v_latest_status is distinct from 'approved' then
      raise exception 'Latest required KYC document is not approved: %', v_type using errcode = '22023';
    end if;
  end loop;

  update public.hotels
     set status = 'pending_review'::public.hotel_status,
         partner_review_note = null,
         updated_at = now()
   where id = p_hotel_id;

  insert into public.partner_onboarding_status_events(
    hotel_id, owner_user_id, from_status, to_status
  )
  values (p_hotel_id, v_hotel.owner_user_id, v_hotel.status::text, 'pending_review');
end;
$function$;

revoke all on function public.partner_submit_property_for_review(uuid) from public, anon;
grant execute on function public.partner_submit_property_for_review(uuid) to authenticated;