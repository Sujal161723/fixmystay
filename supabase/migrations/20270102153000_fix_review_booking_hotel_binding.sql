drop policy if exists "Customers can submit review for own completed stay" on public.hotel_reviews;
create policy "Customers can submit review for own completed stay"
on public.hotel_reviews for insert to authenticated
with check (
 customer_user_id = (select auth.uid())
 and moderation_status = 'pending'
 and moderated_by is null
 and moderated_at is null
 and exists (
  select 1 from public.bookings b
  where b.id = hotel_reviews.booking_id
    and b.hotel_id = hotel_reviews.hotel_id
    and b.customer_user_id = (select auth.uid())
    and b.status = 'checked_out'
 )
);
