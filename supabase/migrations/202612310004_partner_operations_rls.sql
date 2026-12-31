-- Partner operations access policies: hotel owners and assigned staff can read their property.
create policy "Partner team can view assigned hotels" on public.hotels for select to authenticated
using (owner_user_id = (select auth.uid()) or exists (select 1 from public.user_roles ur where ur.user_id = (select auth.uid()) and ur.hotel_id = hotels.id and ur.role in ('hotel_owner','hotel_staff')));

create policy "Partner team can view room categories" on public.room_categories for select to authenticated
using (exists (select 1 from public.hotels h where h.id = room_categories.hotel_id and (h.owner_user_id = (select auth.uid()) or exists (select 1 from public.user_roles ur where ur.user_id = (select auth.uid()) and ur.hotel_id = h.id and ur.role in ('hotel_owner','hotel_staff')))));

create policy "Partner owners manage room categories" on public.room_categories for all to authenticated
using (exists (select 1 from public.hotels h where h.id = room_categories.hotel_id and h.status = 'approved' and (h.owner_user_id = (select auth.uid()) or exists (select 1 from public.user_roles ur where ur.user_id = (select auth.uid()) and ur.hotel_id = h.id and ur.role = 'hotel_owner'))))
with check (exists (select 1 from public.hotels h where h.id = room_categories.hotel_id and h.status = 'approved' and (h.owner_user_id = (select auth.uid()) or exists (select 1 from public.user_roles ur where ur.user_id = (select auth.uid()) and ur.hotel_id = h.id and ur.role = 'hotel_owner'))));

create policy "Partner team can view assigned physical rooms" on public.rooms for select to authenticated
using (exists (select 1 from public.hotels h where h.id = rooms.hotel_id and (h.owner_user_id = (select auth.uid()) or exists (select 1 from public.user_roles ur where ur.user_id = (select auth.uid()) and ur.hotel_id = h.id and ur.role in ('hotel_owner','hotel_staff')))));

create policy "Partner owners manage physical rooms" on public.rooms for all to authenticated
using (exists (select 1 from public.hotels h where h.id = rooms.hotel_id and h.status = 'approved' and (h.owner_user_id = (select auth.uid()) or exists (select 1 from public.user_roles ur where ur.user_id = (select auth.uid()) and ur.hotel_id = h.id and ur.role = 'hotel_owner'))))
with check (exists (select 1 from public.hotels h where h.id = rooms.hotel_id and h.status = 'approved' and (h.owner_user_id = (select auth.uid()) or exists (select 1 from public.user_roles ur where ur.user_id = (select auth.uid()) and ur.hotel_id = h.id and ur.role = 'hotel_owner'))));

create policy "Partner team can view assigned rate plans" on public.rate_plans for select to authenticated
using (exists (select 1 from public.hotels h where h.id = rate_plans.hotel_id and (h.owner_user_id = (select auth.uid()) or exists (select 1 from public.user_roles ur where ur.user_id = (select auth.uid()) and ur.hotel_id = h.id and ur.role in ('hotel_owner','hotel_staff')))));

create policy "Partner owners manage rate plans" on public.rate_plans for all to authenticated
using (exists (select 1 from public.hotels h where h.id = rate_plans.hotel_id and h.status = 'approved' and (h.owner_user_id = (select auth.uid()) or exists (select 1 from public.user_roles ur where ur.user_id = (select auth.uid()) and ur.hotel_id = h.id and ur.role = 'hotel_owner'))))
with check (exists (select 1 from public.hotels h where h.id = rate_plans.hotel_id and h.status = 'approved' and (h.owner_user_id = (select auth.uid()) or exists (select 1 from public.user_roles ur where ur.user_id = (select auth.uid()) and ur.hotel_id = h.id and ur.role = 'hotel_owner'))));

create policy "Partner team can view hotel bookings" on public.bookings for select to authenticated
using (exists (select 1 from public.hotels h where h.id = bookings.hotel_id and (h.owner_user_id = (select auth.uid()) or exists (select 1 from public.user_roles ur where ur.user_id = (select auth.uid()) and ur.hotel_id = h.id and ur.role in ('hotel_owner','hotel_staff')))));
