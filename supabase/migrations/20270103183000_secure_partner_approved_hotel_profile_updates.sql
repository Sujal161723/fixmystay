-- Keep partner profile edits atomic and owner-scoped; direct hotel UPDATE remains restricted.
create or replace function public.partner_update_approved_hotel_profile(
  p_hotel_id uuid,
  p_name text,
  p_address text,
  p_locality text,
  p_city text,
  p_state text,
  p_pincode text,
  p_description text,
  p_check_in_notes text,
  p_cancellation_policy text
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if length(btrim(coalesce(p_name, ''))) < 3
    or length(btrim(coalesce(p_address, ''))) < 8
    or length(btrim(coalesce(p_city, ''))) < 2
    or length(btrim(coalesce(p_state, ''))) < 2
    or (coalesce(p_pincode, '') <> '' and p_pincode !~ '^[1-9][0-9]{5}$')
    or length(coalesce(p_description, '')) > 3000
    or length(coalesce(p_check_in_notes, '')) > 1000
    or length(coalesce(p_cancellation_policy, '')) > 2000
  then
    raise exception 'Enter valid property details' using errcode = '22023';
  end if;

  perform 1
    from public.hotels h
   where h.id = p_hotel_id
     and h.status = 'approved'::public.hotel_status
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
    raise exception 'Approved hotel owner access required' using errcode = '42501';
  end if;

  update public.hotels
     set name = btrim(p_name),
         address = btrim(p_address),
         locality = nullif(btrim(coalesce(p_locality, '')), ''),
         city = btrim(p_city),
         state = btrim(p_state),
         pincode = nullif(btrim(coalesce(p_pincode, '')), ''),
         description = nullif(btrim(coalesce(p_description, '')), ''),
         check_in_notes = nullif(btrim(coalesce(p_check_in_notes, '')), ''),
         cancellation_policy = nullif(btrim(coalesce(p_cancellation_policy, '')), ''),
         updated_at = now()
   where id = p_hotel_id;

  insert into public.admin_audit_logs(actor_user_id, action, entity_type, entity_id, details)
  values (
    v_user,
    'partner_hotel_profile_updated',
    'hotel',
    p_hotel_id,
    jsonb_build_object('name', btrim(p_name), 'city', btrim(p_city), 'updated_by_partner', true)
  );
end;
$function$;

revoke all on function public.partner_update_approved_hotel_profile(uuid,text,text,text,text,text,text,text,text,text) from public, anon;
grant execute on function public.partner_update_approved_hotel_profile(uuid,text,text,text,text,text,text,text,text,text) to authenticated;
