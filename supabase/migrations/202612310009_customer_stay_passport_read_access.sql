create policy "Customers can view hotel for own bookings" on public.hotels for select to authenticated
using (exists(select 1 from public.bookings b where b.hotel_id=hotels.id and b.customer_user_id=(select auth.uid())));
create policy "Customers can view assigned room for own bookings" on public.rooms for select to authenticated
using (exists(select 1 from public.bookings b where b.room_id=rooms.id and b.customer_user_id=(select auth.uid())));
create policy "Customers can view booked room category" on public.room_categories for select to authenticated
using (exists(select 1 from public.rooms r join public.bookings b on b.room_id=r.id where r.room_category_id=room_categories.id and b.customer_user_id=(select auth.uid())));
