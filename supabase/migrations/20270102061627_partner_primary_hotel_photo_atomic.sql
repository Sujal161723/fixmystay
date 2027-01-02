-- Atomically select one primary property photo per approved hotel.
create unique index if not exists hotel_photos_one_primary_per_hotel_idx
  on public.hotel_photos (hotel_id)
  where is_primary = true;

create or replace function public.partner_set_primary_hotel_photo(p_photo_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user uuid := auth.uid();
  v_hotel_id uuid;
begin
  if v_user is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select h.id into v_hotel_id
    from public.hotels h
    join public.hotel_photos p on p.hotel_id = h.id
   where p.id = p_photo_id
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
   for update of h;

  if v_hotel_id is null then
    raise exception 'Approved hotel owner access or photo not found' using errcode = '42501';
  end if;

  update public.hotel_photos
     set is_primary = false
   where hotel_id = v_hotel_id
     and is_primary = true
     and id <> p_photo_id;

  update public.hotel_photos
     set is_primary = true
   where id = p_photo_id
     and hotel_id = v_hotel_id;

  insert into public.admin_audit_logs(actor_user_id, action, entity_type, entity_id, details)
  values (
    v_user,
    'partner_primary_hotel_photo_changed',
    'hotel_photo',
    p_photo_id,
    jsonb_build_object('hotel_id', v_hotel_id)
  );

  return true;
end;
$function$;

revoke all on function public.partner_set_primary_hotel_photo(uuid) from public, anon;
grant execute on function public.partner_set_primary_hotel_photo(uuid) to authenticated;
