-- Serialize check-in with housekeeping room status changes.
create or replace function public.partner_check_in_booking(p_booking_id uuid, p_identity_verified boolean)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_booking public.bookings%rowtype;
  v_room public.rooms%rowtype;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;
  if p_identity_verified is distinct from true then
    raise exception 'Guest identity must be verified before check-in';
  end if;

  select b.* into v_booking
  from public.bookings b
  where b.id = p_booking_id
  for update;

  if not found then raise exception 'Booking not found'; end if;

  if not exists (
    select 1 from public.hotels h
    where h.id = v_booking.hotel_id and h.status = 'approved'
      and (h.owner_user_id = v_user_id or exists (
        select 1 from public.user_roles ur
        where ur.user_id = v_user_id and ur.hotel_id = h.id
          and ur.role in ('hotel_owner','hotel_staff')
      ))
  ) then raise exception 'Not authorized for this property'; end if;

  if v_booking.status <> 'confirmed' then
    raise exception 'Only confirmed bookings can be checked in';
  end if;

  -- Use the same room-row lock as housekeeping and customer booking holds.
  select r.* into v_room
  from public.rooms r
  where r.id = v_booking.room_id and r.hotel_id = v_booking.hotel_id
  for update;

  if not found or not v_room.active
     or v_room.operational_status::text not in ('ready','available') then
    raise exception 'Assigned room is not ready for guest check-in';
  end if;

  update public.bookings
  set status = 'checked_in',
      guest_id_verified_at = now(),
      guest_id_verified_by = v_user_id,
      checked_in_at = now(),
      updated_at = now()
  where id = p_booking_id;

  insert into public.booking_events(booking_id,event_type,event_note,actor_user_id)
  values (p_booking_id,'checked_in','Guest identity physically checked by authorized hotel staff.',v_user_id);
end;
$function$;
