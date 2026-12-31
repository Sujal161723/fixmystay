-- Allow the verified Super Admin to inspect booking and payment lifecycle.
-- No admin write policy is added: booking state remains controlled by customer/partner
-- workflows and trusted payment webhooks.
drop policy if exists "Super admin can view all bookings" on public.bookings;
create policy "Super admin can view all bookings"
on public.bookings for select to authenticated
using (public.is_super_admin());

drop policy if exists "Super admin can view all booking events" on public.booking_events;
create policy "Super admin can view all booking events"
on public.booking_events for select to authenticated
using (public.is_super_admin());

drop policy if exists "Super admin can view payment attempts" on public.payment_attempts;
create policy "Super admin can view payment attempts"
on public.payment_attempts for select to authenticated
using (public.is_super_admin());
