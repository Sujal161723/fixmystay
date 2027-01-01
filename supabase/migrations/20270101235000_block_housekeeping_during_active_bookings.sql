create or replace function public.enforce_room_housekeeping_transition()
returns trigger
language plpgsql
set search_path to ''
as $function$
declare
  old_status text := old.operational_status::text;
  new_status text := new.operational_status::text;
begin
  if old_status = new_status then
    return new;
  end if;

  if exists (
    select 1
    from public.bookings b
    where b.room_id = new.id
      and b.status::text = 'checked_in'
  ) then
    raise exception 'Room has an active checked-in guest';
  end if;

  -- Booking creation/update guards lock the room row before writing a booking.
  -- This room-row trigger therefore serializes housekeeping changes with booking
  -- holds and confirmations, preventing a check-then-update race.
  if new_status in ('cleaning', 'maintenance') and exists (
    select 1
    from public.bookings b
    where b.room_id = new.id
      and (
        (b.status::text = 'confirmed' and b.check_out > now())
        or (
          b.status::text = 'hold'
          and b.hold_expires_at > now()
          and b.check_out > now()
        )
      )
  ) then
    raise exception 'Room has an active or upcoming booking and cannot enter cleaning or maintenance';
  end if;

  if not (
    (old_status in ('ready', 'available') and new_status in ('cleaning', 'maintenance'))
    or (old_status = 'cleaning' and new_status = 'inspection')
    or (old_status = 'inspection' and new_status in ('ready', 'cleaning'))
    or (old_status = 'maintenance' and new_status = 'inspection')
  ) then
    raise exception 'Invalid housekeeping status transition';
  end if;

  return new;
end;
$function$;
