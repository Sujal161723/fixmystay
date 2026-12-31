drop policy if exists "Customers can request own booking cancellation" on public.booking_cancellation_requests;
create policy "Customers can request own booking cancellation"
on public.booking_cancellation_requests for insert to authenticated
with check (
 customer_user_id = (select auth.uid())
 and exists(
  select 1 from public.bookings b
  where b.id = booking_cancellation_requests.booking_id
    and b.customer_user_id = (select auth.uid())
    and b.hotel_id = booking_cancellation_requests.hotel_id
    and b.status in ('confirmed','hold')
 )
);
