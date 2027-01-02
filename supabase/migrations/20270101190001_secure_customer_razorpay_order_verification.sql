create or replace function public.customer_can_verify_razorpay_order(p_order_id text)
returns boolean language sql stable security definer set search_path=''
as $$
 select auth.uid() is not null and exists(
  select 1 from public.payment_attempts pa
  join public.bookings b on b.id=pa.booking_id
  where pa.provider_order_id=p_order_id
    and pa.customer_user_id=auth.uid()
    and b.customer_user_id=auth.uid()
    and b.status in ('hold','confirmed','expired','cancelled','refunded')
 );
$$;
revoke all on function public.customer_can_verify_razorpay_order(text) from public,anon;
grant execute on function public.customer_can_verify_razorpay_order(text) to authenticated;