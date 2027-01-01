create policy "Customers can submit review for own completed stay"
on public.hotel_reviews for insert to authenticated
with check (
 customer_user_id = (select auth.uid())
 and moderation_status = 'pending'
 and moderated_by is null
 and moderated_at is null
 and exists (
  select 1 from public.bookings b
  where b.id = booking_id
    and b.hotel_id = hotel_id
    and b.customer_user_id = (select auth.uid())
    and b.status = 'checked_out'
 )
);

create policy "Customers can view own hotel reviews"
on public.hotel_reviews for select to authenticated
using (customer_user_id = (select auth.uid()));

create policy "Public can view approved hotel reviews"
on public.hotel_reviews for select to anon, authenticated
using (moderation_status = 'approved');
