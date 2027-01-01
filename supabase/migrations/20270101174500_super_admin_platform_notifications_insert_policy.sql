drop policy if exists "super admins create platform notifications" on public.user_notifications;
create policy "super admins create platform notifications" on public.user_notifications for insert to authenticated
with check (exists(select 1 from public.user_roles r where r.user_id=(select auth.uid()) and r.role='super_admin' and r.hotel_id is null));