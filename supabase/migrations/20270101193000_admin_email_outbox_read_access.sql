drop policy if exists "super admins read email outbox" on public.notification_email_outbox;
create policy "super admins read email outbox" on public.notification_email_outbox for select to authenticated
using (exists(select 1 from public.user_roles r where r.user_id=(select auth.uid()) and r.role='super_admin' and r.hotel_id is null));
grant select on public.notification_email_outbox to authenticated;
