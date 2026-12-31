create policy "Partner team can update housekeeping status"
on public.rooms for update to authenticated
using (
  exists (
    select 1 from public.hotels h
    where h.id = rooms.hotel_id and (
      h.owner_user_id = (select auth.uid())
      or exists (
        select 1 from public.user_roles ur
        where ur.user_id = (select auth.uid()) and ur.hotel_id = h.id
          and ur.role in ('hotel_owner','hotel_staff')
      )
    )
  )
)
with check (
  exists (
    select 1 from public.hotels h
    where h.id = rooms.hotel_id and (
      h.owner_user_id = (select auth.uid())
      or exists (
        select 1 from public.user_roles ur
        where ur.user_id = (select auth.uid()) and ur.hotel_id = h.id
          and ur.role in ('hotel_owner','hotel_staff')
      )
    )
  )
);

revoke update on public.rooms from anon, authenticated;
grant update (operational_status) on public.rooms to authenticated;
