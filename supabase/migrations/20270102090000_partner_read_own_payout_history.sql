-- Allow an authenticated hotel partner to read only their own payout statements.
create policy "Hotel partners can view own payouts"
on public.hotel_payouts
for select
to authenticated
using (private.is_hotel_partner(hotel_id));

create policy "Hotel partners can view own payout items"
on public.hotel_payout_items
for select
to authenticated
using (
  exists (
    select 1
    from public.hotel_payouts p
    where p.id = hotel_payout_items.payout_id
      and private.is_hotel_partner(p.hotel_id)
  )
);
