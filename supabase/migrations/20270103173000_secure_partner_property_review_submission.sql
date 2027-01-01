-- Partner applications remain drafts until the owner completes setup and requests review.
create or replace function public.partner_submit_hotel_application(
  p_name text,
  p_address text,
  p_city text,
  p_locality text,
  p_pincode text,
  p_contact_name text,
  p_phone text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user uuid := auth.uid();
  v_slug text;
  v_hotel uuid;
begin
  if v_user is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if length(btrim(coalesce(p_name, ''))) < 3
    or length(btrim(coalesce(p_address, ''))) < 8
    or length(btrim(coalesce(p_city, ''))) < 2
    or length(btrim(coalesce(p_contact_name, ''))) < 2
    or btrim(coalesce(p_phone, '')) !~ '^[6-9][0-9]{9}$'
    or (coalesce(p_pincode, '') <> '' and p_pincode !~ '^[0-9]{6}$')
  then
    raise exception 'Invalid partner application details' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_user::text, 0));

  if exists (
    select 1 from public.hotels h
     where h.owner_user_id = v_user
       and h.status in ('draft', 'pending_review', 'approved', 'suspended')
  ) then
    raise exception 'An active property application already exists for this account' using errcode = '23505';
  end if;

  update public.profiles
     set phone = btrim(p_phone),
         display_name = btrim(p_contact_name),
         updated_at = now()
   where id = v_user;

  v_slug := left(regexp_replace(lower(btrim(p_name)), '[^a-z0-9]+', '-', 'g'), 48)
    || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);

  insert into public.hotels(
    owner_user_id, name, slug, address, locality, city, state, pincode,
    status, management_model, description
  )
  values (
    v_user, btrim(p_name), v_slug, btrim(p_address),
    nullif(btrim(coalesce(p_locality, '')), ''), btrim(p_city),
    'Maharashtra', nullif(btrim(coalesce(p_pincode, '')), ''),
    'draft', 'marketplace',
    'Submitted through the FIXMYSTAY partner onboarding form.'
  )
  returning id into v_hotel;

  return v_hotel;
end;
$function$;

revoke all on function public.partner_submit_hotel_application(text,text,text,text,text,text,text) from public, anon;
grant execute on function public.partner_submit_hotel_application(text,text,text,text,text,text,text) to authenticated;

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
    or length(btrim(coalesce(v_hotel.description, ''))) < 2
  then
    raise exception 'Complete property name, address, city and description before submission' using errcode = '22023';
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
