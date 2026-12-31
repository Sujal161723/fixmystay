create policy "Partner team can reassign hotel bookings"
on public.bookings for update to authenticated
using (
  exists (
    select 1 from public.hotels h
    where h.id = bookings.hotel_id and (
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
    where h.id = bookings.hotel_id and (
      h.owner_user_id = (select auth.uid())
      or exists (
        select 1 from public.user_roles ur
        where ur.user_id = (select auth.uid()) and ur.hotel_id = h.id
          and ur.role in ('hotel_owner','hotel_staff')
      )
    )
  )
);

revoke update on public.bookings from anon, authenticated;
grant update (room_id) on public.bookings to authenticated;
