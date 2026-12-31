create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create or replace function private.is_hotel_partner(p_hotel_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select auth.uid() is not null and exists (
    select 1
    from public.hotels h
    where h.id = p_hotel_id
      and (
        h.owner_user_id = (select auth.uid())
        or exists (
          select 1
          from public.user_roles ur
          where ur.user_id = (select auth.uid())
            and ur.hotel_id = h.id
            and ur.role = any (array['hotel_owner'::public.app_role, 'hotel_staff'::public.app_role])
        )
      )
  );
$function$;

create or replace function private.customer_has_hotel_booking(p_hotel_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select auth.uid() is not null and exists (
    select 1
    from public.bookings b
    where b.hotel_id = p_hotel_id
      and b.customer_user_id = (select auth.uid())
  );
$function$;

revoke all on function private.is_hotel_partner(uuid) from public, anon;
revoke all on function private.customer_has_hotel_booking(uuid) from public, anon;
grant execute on function private.is_hotel_partner(uuid) to authenticated;
grant execute on function private.customer_has_hotel_booking(uuid) to authenticated;

drop policy if exists "Customers can view hotel for own bookings" on public.hotels;
create policy "Customers can view hotel for own bookings"
on public.hotels for select to authenticated
using (private.customer_has_hotel_booking(id));

drop policy if exists "Partner team can view assigned hotels" on public.hotels;
create policy "Partner team can view assigned hotels"
on public.hotels for select to authenticated
using (private.is_hotel_partner(id));

drop policy if exists "Partner team can view hotel bookings" on public.bookings;
create policy "Partner team can view hotel bookings"
on public.bookings for select to authenticated
using (private.is_hotel_partner(hotel_id));

drop policy if exists "Partner team can reassign hotel bookings" on public.bookings;
create policy "Partner team can reassign hotel bookings"
on public.bookings for update to authenticated
using (private.is_hotel_partner(hotel_id))
with check (private.is_hotel_partner(hotel_id));

drop policy if exists "Partner team can view hotel cancellation requests" on public.booking_cancellation_requests;
create policy "Partner team can view hotel cancellation requests"
on public.booking_cancellation_requests for select to authenticated
using (private.is_hotel_partner(hotel_id));

drop policy if exists "Partner team can review cancellation requests" on public.booking_cancellation_requests;
create policy "Partner team can review cancellation requests"
on public.booking_cancellation_requests for update to authenticated
using (
  status = any (array['requested'::text, 'under_review'::text])
  and private.is_hotel_partner(hotel_id)
)
with check (
  status = any (array['under_review'::text, 'rejected'::text])
  and reviewed_by = (select auth.uid())
  and private.is_hotel_partner(hotel_id)
);
