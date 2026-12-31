-- Restrict provider-order attachment to the trusted Edge Function (service_role).
drop function if exists public.customer_attach_razorpay_order(uuid,text,bigint,text);
create or replace function public.customer_attach_razorpay_order(
  p_booking_id uuid, p_customer_user_id uuid, p_order_id text, p_amount_paise bigint, p_currency text
) returns void language plpgsql security definer set search_path = ''
as $$
declare v_booking public.bookings%rowtype;
begin
  select * into v_booking from public.bookings
    where id=p_booking_id and customer_user_id=p_customer_user_id for update;
  if not found or v_booking.status <> 'hold' or v_booking.hold_expires_at <= now() then
    raise exception 'Booking hold expired or is not payable';
  end if;
  if p_order_id !~ '^order_[A-Za-z0-9]+$' or p_amount_paise <> v_booking.total_amount_paise
     or upper(p_currency) <> upper(v_booking.currency::text) then
    raise exception 'Payment order details do not match booking';
  end if;
  insert into public.payment_attempts(booking_id,customer_user_id,provider_order_id,amount_paise,currency)
  values(v_booking.id,p_customer_user_id,p_order_id,p_amount_paise,upper(p_currency));
end;
$$;
revoke all on function public.customer_attach_razorpay_order(uuid,uuid,text,bigint,text) from public, anon, authenticated;
grant execute on function public.customer_attach_razorpay_order(uuid,uuid,text,bigint,text) to service_role;
