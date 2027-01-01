create policy "Partner team can view hotel booking events"
on public.booking_events
for select
to authenticated
using (
  exists (
    select 1
    from public.bookings b
    where b.id = booking_events.booking_id
      and private.is_hotel_partner(b.hotel_id)
  )
);
