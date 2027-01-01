-- Bound the anonymous public availability search so the SECURITY DEFINER
-- RPC cannot be used for unbounded city-wide inventory enumeration.
CREATE OR REPLACE FUNCTION public.public_search_available_rooms(
  p_city text,
  p_check_in timestamptz,
  p_duration_minutes integer
)
RETURNS TABLE(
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
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_city text := nullif(trim(coalesce(p_city, '')), '');
  v_check_out timestamptz;
BEGIN
  IF v_city IS NULL OR char_length(v_city) < 2 OR char_length(v_city) > 80 THEN
    RAISE EXCEPTION 'Enter a destination between 2 and 80 characters' USING errcode = '22023';
  END IF;
  IF p_check_in IS NULL OR p_check_in <= now() THEN
    RAISE EXCEPTION 'Choose a future check-in time' USING errcode = '22023';
  END IF;
  IF p_duration_minutes IS NULL OR p_duration_minutes < 60 OR p_duration_minutes > 4320 THEN
    RAISE EXCEPTION 'Stay duration must be between 1 and 72 hours' USING errcode = '22023';
  END IF;

  v_check_out := p_check_in + make_interval(mins => p_duration_minutes);

  RETURN QUERY
  SELECT
    h.id,
    h.name,
    h.city,
    h.locality,
    r.id,
    rc.id,
    rc.name,
    rc.max_guests,
    rp.id,
    rp.label,
    rp.duration_minutes,
    rp.price_paise
  FROM public.hotels h
  JOIN public.rooms r
    ON r.hotel_id = h.id
  JOIN public.room_categories rc
    ON rc.id = r.room_category_id
   AND rc.hotel_id = h.id
  JOIN public.rate_plans rp
    ON rp.hotel_id = h.id
   AND rp.room_category_id = rc.id
  WHERE h.status = 'approved'
    AND h.city ILIKE '%' || v_city || '%'
    AND r.active
    AND r.operational_status IN ('ready', 'available')
    AND rc.active
    AND rp.active
    AND rp.duration_minutes = p_duration_minutes
    AND NOT EXISTS (
      SELECT 1
      FROM public.bookings b
      WHERE b.room_id = r.id
        AND b.check_in < v_check_out
        AND b.check_out > p_check_in
        AND (
          b.status IN ('confirmed', 'checked_in')
          OR (b.status = 'hold' AND b.hold_expires_at > now())
        )
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.room_inventory_blocks ib
      WHERE ib.room_id = r.id
        AND ib.status = 'active'
        AND ib.starts_at < v_check_out
        AND ib.ends_at > p_check_in
    )
  ORDER BY rp.price_paise, h.name
  LIMIT 100;
END;
$function$;

REVOKE ALL ON FUNCTION public.public_search_available_rooms(text, timestamptz, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.public_search_available_rooms(text, timestamptz, integer) TO anon, authenticated, service_role;
