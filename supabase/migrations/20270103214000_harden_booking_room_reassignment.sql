-- Harden room reassignment against stale holds and deterministic room-lock ordering.
-- Booking rows are locked first; all involved room rows are then locked by ascending UUID
-- so simultaneous A->B and B->A reassignments cannot deadlock on opposite room locks.

create or replace function public.partner_reassign_booking_room(p_booking_id uuid, p_room_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_booking public.bookings%rowtype;
  v_target public.rooms%rowtype;
  v_expected_category uuid;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  select b.* into v_booking
  from public.bookings b
  where b.id = p_booking_id
  for update;

  if not found then raise exception 'Booking not found'; end if;

  if not exists (
    select 1 from public.hotels h
    where h.id = v_booking.hotel_id
      and h.status = 'approved'
      and (
        h.owner_user_id = v_user_id
        or exists (
          select 1 from public.user_roles ur
          where ur.user_id = v_user_id
            and ur.hotel_id = h.id
            and ur.role in ('hotel_owner','hotel_staff')
        )
      )
  ) then
    raise exception 'Not authorized for this property';
  end if;

  if v_booking.status not in ('hold','confirmed') then
    raise exception 'Only held or confirmed bookings can be reassigned';
  end if;

  if v_booking.status = 'hold'
     and (v_booking.hold_expires_at is null or v_booking.hold_expires_at <= pg_catalog.now()) then
    raise exception 'Expired booking holds cannot be reassigned';
  end if;

  if v_booking.room_id = p_room_id then
    raise exception 'Booking is already assigned to this room';
  end if;

  -- Lock source and destination in one deterministic order to prevent cross-reassignment deadlocks.
  perform 1
  from public.rooms r
  where r.hotel_id = v_booking.hotel_id
    and r.id in (v_booking.room_id, p_room_id)
  order by r.id
  for update;

  select r.* into v_target
  from public.rooms r
  where r.id = p_room_id
    and r.hotel_id = v_booking.hotel_id;

  if not found or not v_target.active
     or v_target.operational_status not in ('ready','available') then
    raise exception 'Target room must be active and ready in the same hotel';
  end if;

  select coalesce(rp.room_category_id, current_room.room_category_id)
  into v_expected_category
  from public.rooms current_room
  left join public.rate_plans rp
    on rp.id = v_booking.rate_plan_id
   and rp.hotel_id = v_booking.hotel_id
  where current_room.id = v_booking.room_id
    and current_room.hotel_id = v_booking.hotel_id;

  if v_expected_category is null or v_target.room_category_id <> v_expected_category then
    raise exception 'Target room must match the booked room category';
  end if;

  update public.bookings
  set room_id = p_room_id, updated_at = pg_catalog.now()
  where id = p_booking_id;

  insert into public.booking_events(booking_id,event_type,event_note,actor_user_id)
  values (
    p_booking_id,
    'room_reassigned',
    'Room reassigned by authorized hotel partner from ' || v_booking.room_id::text || ' to ' || p_room_id::text,
    v_user_id
  );

  insert into public.admin_audit_logs(actor_user_id,action,entity_type,entity_id,details)
  values (
    v_user_id,
    'partner_booking_room_reassigned',
    'booking',
    p_booking_id,
    jsonb_build_object(
      'hotel_id', v_booking.hotel_id,
      'previous_room_id', v_booking.room_id,
      'new_room_id', p_room_id
    )
  );
exception
  when exclusion_violation then
    raise exception 'Target room is already assigned during this booking window';
end;
$function$;

create or replace function public.admin_reassign_booking_room(p_booking_id uuid, p_room_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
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

  if v_booking.status = 'hold'
     and (v_booking.hold_expires_at is null or v_booking.hold_expires_at <= pg_catalog.now()) then
    raise exception 'Expired booking holds cannot be reassigned';
  end if;

  if v_booking.room_id = p_room_id then
    raise exception 'Booking is already assigned to this room';
  end if;

  perform 1
  from public.rooms r
  where r.hotel_id = v_booking.hotel_id
    and r.id in (v_booking.room_id, p_room_id)
  order by r.id
  for update;

  select r.* into v_target
  from public.rooms r
  where r.id = p_room_id and r.hotel_id = v_booking.hotel_id;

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

  update public.bookings
  set room_id = p_room_id, updated_at = pg_catalog.now()
  where id = p_booking_id;

  insert into public.booking_events(booking_id,event_type,event_note,actor_user_id)
  values (p_booking_id,'room_reassigned',
    'Room reassigned by Super Admin from ' || v_booking.room_id::text || ' to ' || p_room_id::text,
    v_user_id);

  insert into public.admin_audit_logs(actor_user_id,action,entity_type,entity_id,details)
  values(v_user_id,'booking_room_reassigned','booking',p_booking_id,
    jsonb_build_object('hotel_id',v_booking.hotel_id,'previous_room_id',v_booking.room_id,'new_room_id',p_room_id));
exception
  when exclusion_violation then
    raise exception 'Target room is already assigned during this booking window';
end;
$function$;

revoke all on function public.partner_reassign_booking_room(uuid, uuid) from public, anon;
grant execute on function public.partner_reassign_booking_room(uuid, uuid) to authenticated;
revoke all on function public.admin_reassign_booking_room(uuid, uuid) from public, anon;
grant execute on function public.admin_reassign_booking_room(uuid, uuid) to authenticated;
