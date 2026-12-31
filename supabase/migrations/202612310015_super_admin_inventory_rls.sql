-- Allow the single verified Super Admin to manage inventory for any hotel.
create policy "Super admin can manage room categories" on public.room_categories for all to authenticated using (public.is_super_admin()) with check (public.is_super_admin());
create policy "Super admin can manage physical rooms" on public.rooms for all to authenticated using (public.is_super_admin()) with check (public.is_super_admin());
create policy "Super admin can manage rate plans" on public.rate_plans for all to authenticated using (public.is_super_admin()) with check (public.is_super_admin());
create policy "Super admin can manage hotel photos" on public.hotel_photos for all to authenticated using (public.is_super_admin()) with check (public.is_super_admin());
