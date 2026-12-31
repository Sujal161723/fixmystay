drop policy if exists "Partner team can review cancellation requests" on public.booking_cancellation_requests;
create policy "Partner team can review cancellation requests"
on public.booking_cancellation_requests for update to authenticated
using (
 status in ('requested','under_review')
 and exists(
  select 1 from public.hotels h where h.id=booking_cancellation_requests.hotel_id
   and (h.owner_user_id=(select auth.uid()) or exists(
    select 1 from public.user_roles ur where ur.user_id=(select auth.uid())
     and ur.hotel_id=h.id and ur.role in ('hotel_owner','hotel_staff')
   ))
 )
)
with check (
 status in ('under_review','rejected')
 and reviewed_by=(select auth.uid())
 and exists(
  select 1 from public.hotels h where h.id=booking_cancellation_requests.hotel_id
   and (h.owner_user_id=(select auth.uid()) or exists(
    select 1 from public.user_roles ur where ur.user_id=(select auth.uid())
     and ur.hotel_id=h.id and ur.role in ('hotel_owner','hotel_staff')
   ))
 )
);
