-- Customer-facing availability search and transactional booking holds.
-- Payment confirmation is intentionally NOT implemented here; a hold is not a paid booking.

create or replace function public.customer_search_available_rooms(
  p_city text,
  p_check_in timestamptz,
  p_duration_minutes integer
)
returns table (
  hotel_id uuid,
  hotel_name text,
  city text,
  locality text,
  room_id uuid,
  room_category_id uuid,
  room_category_name text,
  max_guests integer,
  rate_plan_id uuid,
  rate_label text,
  duration_minutes integer,
  price_paise bigint
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_check_out timestamptz := p_check_in + make_interval(mins => p_duration_minutes);
begin
  if auth.uid() is null then raise exception 'Please sign in to search bookable rooms'; end if;
  if nullif(trim(coalesce(p_city,'')),'') is null then raise exception 'Enter a destination'; end if;
  if p_check_in is null or p_check_in <= now() then raise exception 'Choose a future check-in time'; end if;
  if p_duration_minutes is null or p_duration_minutes < 60 or p_duration_minutes > 4320 then
    raise exception 'Stay duration must be between 1 and 72 hours';
  end if;

  update public.bookings b set status='expired', updated_at=now()
  where b.status='hold' and b.hold_expires_at is not null and b.hold_expires_at <= now();

  return query
  select h.id, h.name, h.city, h.locality, r.id, rc.id, rc.name, rc.max_guests,
         rp.id, rp.label, rp.duration_minutes, rp.price_paise
  from public.hotels h
  join public.rooms r on r.hotel_id=h.id
  join public.room_categories rc on rc.id=r.room_category_id and rc.hotel_id=h.id
  join public.rate_plans rp on rp.hotel_id=h.id and rp.room_category_id=rc.id
  where h.status='approved'
    and h.city ilike '%' || trim(p_city) || '%'
    and r.active=true and r.operational_status in ('ready','available')
    and rc.active=true and rp.active=true
    and rp.duration_minutes=p_duration_minutes
    and not exists (
      select 1 from public.bookings b
      where b.room_id=r.id
        and b.check_in < v_check_out and b.check_out > p_check_in
        and (b.status in ('confirmed','checked_in')
          or (b.status='hold' and b.hold_expires_at > now()))
    )
  order by rp.price_paise asc, h.name asc;
end;
$$;

create or replace function public.customer_create_booking_hold(
  p_hotel_id uuid,
  p_room_id uuid,
  p_rate_plan_id uuid,
  p_check_in timestamptz,
  p_guest_name text,
  p_guest_phone text
)
returns table (booking_id uuid, booking_code text, hold_expires_at timestamptz, total_amount_paise bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_rate public.rate_plans%rowtype;
  v_room public.rooms%rowtype;
  v_booking_id uuid;
  v_code text;
  v_expiry timestamptz := now() + interval '10 minutes';
  v_check_out timestamptz;
begin
  if v_user_id is null then raise exception 'Please sign in before booking'; end if;
  if length(trim(coalesce(p_guest_name,''))) < 2 then raise exception 'Enter the guest name'; end if;
  if trim(coalesce(p_guest_phone,'')) !~ '^[6-9][0-9]{9}$' then raise exception 'Enter a valid 10-digit mobile number'; end if;
  if p_check_in is null or p_check_in <= now() then raise exception 'Choose a future check-in time'; end if;

  update public.bookings b set status='expired', updated_at=now()
  where b.status='hold' and b.hold_expires_at is not null and b.hold_expires_at <= now();

  select * into v_rate from public.rate_plans
  where id=p_rate_plan_id and hotel_id=p_hotel_id and active=true;
  if not found then raise exception 'Selected rate plan is no longer available'; end if;

  select * into v_room from public.rooms
  where id=p_room_id and hotel_id=p_hotel_id and room_category_id=v_rate.room_category_id
    and active=true and operational_status in ('ready','available');
  if not found then raise exception 'Selected room is no longer bookable'; end if;

  v_check_out := p_check_in + make_interval(mins => v_rate.duration_minutes);
  v_booking_id := gen_random_uuid();
  v_code := 'FMS-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,10));

  insert into public.bookings(
    id, booking_code, customer_user_id, hotel_id, room_id, rate_plan_id,
    guest_name, guest_phone, check_in, check_out, status, hold_expires_at,
    total_amount_paise, currency
  ) values (
    v_booking_id, v_code, v_user_id, p_hotel_id, p_room_id, p_rate_plan_id,
    trim(p_guest_name), trim(p_guest_phone), p_check_in, v_check_out, 'hold', v_expiry,
    v_rate.price_paise, v_rate.currency
  );

  insert into public.booking_events(booking_id,event_type,event_note,actor_user_id)
  values(v_booking_id,'hold_created','A 10-minute booking hold was created. Payment is not yet confirmed.',v_user_id);

  return query select v_booking_id, v_code, v_expiry, v_rate.price_paise;
exception
  when exclusion_violation then
    raise exception 'This room was just reserved by someone else. Please search again.';
end;
$$;

revoke all on function public.customer_search_available_rooms(text,timestamptz,integer) from public, anon;
revoke all on function public.customer_create_booking_hold(uuid,uuid,uuid,timestamptz,text,text) from public, anon;
grant execute on function public.customer_search_available_rooms(text,timestamptz,integer) to authenticated;
grant execute on function public.customer_create_booking_hold(uuid,uuid,uuid,timestamptz,text,text) to authenticated;
