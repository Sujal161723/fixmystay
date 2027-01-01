drop policy if exists "public reads active featured slots" on public.hotel_featured_slots;
create policy "public reads active featured slots"
on public.hotel_featured_slots
for select to anon, authenticated
using (status = 'active' and starts_at <= now() and expires_at > now());
