create or replace function public.admin_list_refund_operations()
returns table(
  id uuid, cancellation_request_id uuid, booking_id uuid, payment_attempt_id uuid,
  provider_payment_id text, amount_paise bigint, currency text, provider_refund_id text,
  status text, created_at timestamptz, updated_at timestamptz, booking_code text,
  hotel_name text, cancellation_reason text, cancellation_status text
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.user_roles ur
    where ur.user_id = auth.uid() and ur.role = 'super_admin' and ur.hotel_id is null) then
    raise exception 'Super Admin access required';
  end if;
  return query
  select ro.id, ro.cancellation_request_id, ro.booking_id, ro.payment_attempt_id,
    ro.provider_payment_id, ro.amount_paise, ro.currency, ro.provider_refund_id,
    ro.status, ro.created_at, ro.updated_at, b.booking_code, h.name, cr.reason, cr.status
  from public.refund_operations ro
  join public.bookings b on b.id = ro.booking_id
  join public.hotels h on h.id = b.hotel_id
  join public.booking_cancellation_requests cr on cr.id = ro.cancellation_request_id
  order by ro.created_at desc limit 100;
end;
$$;
revoke all on function public.admin_list_refund_operations() from public, anon;
grant execute on function public.admin_list_refund_operations() to authenticated;
