-- Targeted indexes for the Super Admin dashboard's date/status/room queue filters.
-- These support existing dashboard queries without changing row-level authorization or result semantics.
CREATE INDEX IF NOT EXISTS bookings_created_at_desc_idx
  ON public.bookings (created_at DESC);

CREATE INDEX IF NOT EXISTS bookings_check_out_active_idx
  ON public.bookings (check_out)
  WHERE status IN ('checked_in', 'checked_out');

CREATE INDEX IF NOT EXISTS rooms_active_operational_status_code_idx
  ON public.rooms (operational_status, room_code)
  WHERE active = true;

CREATE INDEX IF NOT EXISTS hotels_created_at_desc_idx
  ON public.hotels (created_at DESC);

CREATE INDEX IF NOT EXISTS hotel_payouts_open_status_idx
  ON public.hotel_payouts (status)
  WHERE status IN ('draft', 'approved', 'processing', 'on_hold');
