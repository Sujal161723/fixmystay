create or replace function public.public_search_available_rooms(
  p_city text,
  p_check_in timestamptz,
  p_duration_minutes integer
)
returns table(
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
as $function$
declare
  v_city text := nullif(trim(coalesce(p_city, '')), '');
  v_check_out timestamptz;
begin
  if v_city is null then
    raise exception 'Enter a destination' using errcode = '22023';
  end if;
  if p_check_in is null or p_check_in <= now() then
    raise exception 'Choose a future check-in time' using errcode = '22023';
  end if;
  if p_duration_minutes is null or p_duration_minutes < 60 or p_duration_minutes > 4320 then
    raise exception 'Stay duration must be between 1 and 72 hours' using errcode = '22023';
  end if;
  v_check_out := p_check_in + make_interval(mins => p_duration_minutes);

  return query
  select h.id, h.name, h.city, h.locality, r.id, rc.id, rc.name, rc.max_guests,
         rp.id, rp.label, rp.duration_minutes, rp.price_paise
  from public.hotels h
  join public.rooms r on r.hotel_id = h.id
  join public.room_categories rc on rc.id = r.room_category_id and rc.hotel_id = h.id
  join public.rate_plans rp on rp.hotel_id = h.id and rp.room_category_id = rc.id
  where h.status = 'approved'
    and h.city ilike '%' || v_city || '%'
    and r.active and r.operational_status in ('ready', 'available')
    and rc.active and rp.active and rp.duration_minutes = p_duration_minutes
    and not exists (
      select 1 from public.bookings b
      where b.room_id = r.id and b.check_in < v_check_out and b.check_out > p_check_in
        and (b.status in ('confirmed', 'checked_in')
          or (b.status = 'hold' and b.hold_expires_at > now()))
    )
    and not exists (
      select 1 from public.room_inventory_blocks ib
      where ib.room_id = r.id and ib.status = 'active'
        and ib.starts_at < v_check_out and ib.ends_at > p_check_in
    )
  order by rp.price_paise, h.name;
end;
$function$;

revoke all on function public.public_search_available_rooms(text, timestamptz, integer) from public;
grant execute on function public.public_search_available_rooms(text, timestamptz, integer) to anon, authenticated, service_role;
