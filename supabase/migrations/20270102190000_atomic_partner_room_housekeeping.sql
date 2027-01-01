-- Serialize housekeeping changes with customer booking-hold creation.
-- Both operations lock the room row before inspecting or changing inventory.
do $migration$
declare
  v_definition text;
  v_old text := 'and active=true and operational_status in (''ready'',''available'');';
  v_new text := 'and active=true and operational_status in (''ready'',''available'') for update;';
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.customer_create_booking_hold(uuid,uuid,uuid,timestamp with time zone,text,text)'::regprocedure
  );
  if position(v_new in v_definition) = 0 then
    if position(v_old in v_definition) = 0 then
      raise exception 'Expected room availability query not found; refusing unsafe function rewrite';
    end if;
    v_definition := replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;
end;
$migration$;

create or replace function public.partner_update_room_operational_status(
  p_room_id uuid,
  p_next_status text
)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_room public.rooms%rowtype;
  v_now timestamptz := now();
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  if p_next_status not in ('cleaning','inspection','ready','maintenance') then
    raise exception 'Invalid room status request';
  end if;

  select r.* into v_room
  from public.rooms r
  where r.id = p_room_id
  for update;

  if not found then
    raise exception 'Room not found or access denied';
  end if;

  if not exists (
    select 1 from public.hotels h
    where h.id = v_room.hotel_id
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
    raise exception 'Not authorized to manage this room';
  end if;

  if not (
    (v_room.operational_status::text in ('ready','available') and p_next_status in ('cleaning','maintenance'))
    or (v_room.operational_status::text = 'cleaning' and p_next_status = 'inspection')
    or (v_room.operational_status::text = 'inspection' and p_next_status in ('ready','cleaning'))
    or (v_room.operational_status::text = 'maintenance' and p_next_status = 'inspection')
  ) then
    raise exception 'Invalid housekeeping step. Follow the room workflow';
  end if;

  if p_next_status = 'maintenance' then
    if exists (
      select 1 from public.bookings b
      where b.room_id = p_room_id
        and (
          b.status::text = 'checked_in'
          or (
            b.status::text = 'confirmed'
            and b.check_out > v_now
          )
          or (
            b.status::text = 'hold'
            and b.check_out > v_now
            and b.hold_expires_at > v_now
          )
        )
    ) then
      raise exception 'This room has an active or upcoming reservation. Reassign the booking before maintenance';
    end if;
  end if;

  update public.rooms
  set operational_status = p_next_status::public.room_operational_status
  where id = p_room_id;

  insert into public.admin_audit_logs(actor_user_id,action,entity_type,entity_id,details)
  values (
    v_user_id,
    'room_operational_status_changed',
    'room',
    p_room_id,
    jsonb_build_object(
      'hotel_id', v_room.hotel_id,
      'previous_status', v_room.operational_status::text,
      'new_status', p_next_status
    )
  );
exception
  when check_violation then
    raise exception 'Invalid room status transition';
end;
$function$;

revoke all on function public.partner_update_room_operational_status(uuid,text) from public;
revoke all on function public.partner_update_room_operational_status(uuid,text) from anon;
grant execute on function public.partner_update_room_operational_status(uuid,text) to authenticated;
