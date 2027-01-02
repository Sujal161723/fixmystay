CREATE OR REPLACE FUNCTION public.admin_dashboard_metrics(
  p_day_start timestamptz,
  p_day_end timestamptz,
  p_week_start timestamptz
) RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_result jsonb;
BEGIN
  IF v_user_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = v_user_id AND role = 'super_admin' AND hotel_id IS NULL
  ) THEN
    RAISE EXCEPTION 'Super Admin access required' USING ERRCODE = '42501';
  END IF;
  SELECT jsonb_build_object(
    'booking_count', (SELECT count(*) FROM public.bookings),
    'today_confirmed_count', (SELECT count(*) FROM public.bookings WHERE created_at >= p_day_start AND created_at < p_day_end AND status::text IN ('confirmed','checked_in','checked_out')),
    'today_revenue_paise', (SELECT COALESCE(sum(total_amount_paise),0) FROM public.bookings WHERE created_at >= p_day_start AND created_at < p_day_end AND status::text IN ('confirmed','checked_in','checked_out')),
    'trend', (SELECT COALESCE(jsonb_agg(jsonb_build_object('day', d.day::date, 'count', COALESCE(x.booking_count,0), 'revenue', COALESCE(x.revenue_paise,0)) ORDER BY d.day), '[]'::jsonb)
      FROM generate_series(p_week_start::date, p_day_start::date, interval '1 day') AS d(day)
      LEFT JOIN LATERAL (SELECT count(*) AS booking_count, COALESCE(sum(total_amount_paise) FILTER (WHERE status::text IN ('confirmed','checked_in','checked_out')),0) AS revenue_paise
        FROM public.bookings b WHERE b.created_at >= d.day AND b.created_at < d.day + interval '1 day') x ON true),
    'room_total', (SELECT count(*) FROM public.rooms WHERE active = true),
    'room_ready', (SELECT count(*) FROM public.rooms WHERE active = true AND operational_status::text IN ('ready','available')),
    'room_occupied', (SELECT count(*) FROM public.rooms WHERE active = true AND operational_status::text = 'occupied'),
    'room_cleaning', (SELECT count(*) FROM public.rooms WHERE active = true AND operational_status::text = 'cleaning'),
    'room_maintenance', (SELECT count(*) FROM public.rooms WHERE active = true AND operational_status::text = 'maintenance'),
    'pending_kyc', (SELECT count(*) FROM public.hotel_kyc_documents WHERE verification_status::text = 'pending'),
    'open_ticket_count', (SELECT count(*) FROM public.support_tickets WHERE status::text IN ('open','in_progress','waiting_customer')),
    'open_payout_paise', (SELECT COALESCE(sum(net_payable_paise),0) FROM public.hotel_payouts WHERE status::text IN ('draft','approved','processing','on_hold')),
    'open_commission_paise', (SELECT COALESCE(sum(commission_paise),0) FROM public.hotel_payouts WHERE status::text IN ('draft','approved','processing','on_hold'))
  ) INTO v_result;
  RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_dashboard_metrics(timestamptz,timestamptz,timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_dashboard_metrics(timestamptz,timestamptz,timestamptz) TO authenticated;
