-- A booking must not be included in two payout periods for the same hotel.
-- Overlapping payout windows can otherwise create duplicate settlement items,
-- and refund reconciliation can associate a refund with an arbitrary payout.
-- Failed/paid periods remain reserved as historical settlement windows.

do $$
begin
  if exists (
    select 1
    from public.hotel_payouts a
    join public.hotel_payouts b
      on a.hotel_id = b.hotel_id
     and a.id < b.id
     and daterange(a.period_start, a.period_end + 1, '[)')
         && daterange(b.period_start, b.period_end + 1, '[)')
  ) then
    raise exception 'Overlapping hotel payout periods exist; reconcile them before adding the exclusion constraint';
  end if;
end;
$$;

alter table public.hotel_payouts
  add constraint hotel_payouts_no_overlapping_hotel_periods
  exclude using gist (
    hotel_id extensions.gist_uuid_ops with =,
    daterange(period_start, period_end + 1, '[)') with &&
  );

