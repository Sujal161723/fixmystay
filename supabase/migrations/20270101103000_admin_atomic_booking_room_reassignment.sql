-- Atomic Super Admin room reassignment with overlap protection and immutable audit trail.
create or replace function public.admin_reassign_booking_room(p_booking_id uuid, p_room_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_booking public.bookings%rowtype;
  v_target public.rooms%rowtype;
  v_expected_category uuid;
begin
  if v_user_id is null or not public.is_super_admin() then
    raise exception 'Super Admin access required';
  end if;

  select b.* into v_booking
  from public.bookings b
  where b.id = p_booking_id
  for update;

  if not found then raise exception 'Booking not found'; end if;
  if v_booking.status not in ('hold','confirmed') then
    raise exception 'Only held or confirmed bookings can be reassigned';
  end if;

  select r.* into v_target
  from public.rooms r
  where r.id = p_room_id and r.hotel_id = v_booking.hotel_id
  for update;

  if not found or not v_target.active or v_target.operational_status not in ('ready','available') then
    raise exception 'Target room must be active and ready in the same hotel';
  end if;

  select coalesce(rp.room_category_id, current_room.room_category_id)
  into v_expected_category
  from public.rooms current_room
  left join public.rate_plans rp
    on rp.id = v_booking.rate_plan_id and rp.hotel_id = v_booking.hotel_id
  where current_room.id = v_booking.room_id and current_room.hotel_id = v_booking.hotel_id;

  if v_expected_category is null or v_target.room_category_id <> v_expected_category then
    raise exception 'Target room must match the booked room category';
  end if;

  if v_booking.room_id = p_room_id then
    raise exception 'Booking is already assigned to this room';
  end if;

  update public.bookings
  set room_id = p_room_id, updated_at = now()
  where id = p_booking_id;

  insert into public.booking_events(booking_id,event_type,event_note,actor_user_id)
  values (p_booking_id,'room_reassigned',
    'Room reassigned by Super Admin from ' || v_booking.room_id::text || ' to ' || p_room_id::text,
    v_user_id);

  insert into public.admin_audit_logs(actor_user_id,action,entity_type,entity_id,details)
  values(v_user_id,'booking_room_reassigned','booking',p_booking_id,
    jsonb_build_object('previous_room_id',v_booking.room_id,'new_room_id',p_room_id));
exception
  when exclusion_violation then
    raise exception 'Target room is already assigned during this booking window';
end;
$$;

revoke all on function public.admin_reassign_booking_room(uuid,uuid) from public, anon;
grant execute on function public.admin_reassign_booking_room(uuid,uuid) to authenticated;
