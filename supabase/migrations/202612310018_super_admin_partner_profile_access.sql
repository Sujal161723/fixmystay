-- Super Admin needs the verified partner display name and phone for ownership review.
create policy "Super admin can view partner profiles" on public.profiles for select to authenticated
using (public.is_super_admin());
