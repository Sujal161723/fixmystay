-- Expire stale unpaid booking holds in bounded batches and release their room reservation.
-- The bookings exclusion constraint considers only hold/confirmed/checked_in statuses,
-- so changing a stale hold to expired atomically releases the room's time window.

create or replace function public.expire_stale_booking_holds(p_batch_size integer default 500)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_expired_count integer := 0;
begin
  if p_batch_size is null or p_batch_size < 1 or p_batch_size > 5000 then
    raise exception 'Batch size must be between 1 and 5000';
  end if;

  with stale_holds as (
    select b.id
    from public.bookings b
    where b.status = 'hold'
      and b.hold_expires_at is not null
      and b.hold_expires_at <= pg_catalog.now()
    order by b.hold_expires_at, b.id
    for update skip locked
    limit p_batch_size
  ),
  expired as (
    update public.bookings b
    set status = 'expired',
        updated_at = pg_catalog.now()
    from stale_holds s
    where b.id = s.id
      and b.status = 'hold'
    returning b.id
  )
  insert into public.booking_events (booking_id, event_type, event_note, actor_user_id)
  select e.id, 'hold_expired',
         'Unpaid booking hold expired automatically; room availability released.',
         null
  from expired e;

  get diagnostics v_expired_count = row_count;
  return v_expired_count;
end;
$$;

revoke all on function public.expire_stale_booking_holds(integer) from public, anon, authenticated;
grant execute on function public.expire_stale_booking_holds(integer) to service_role;

-- Supabase-managed pg_cron runs this bounded cleanup every minute.
create extension if not exists pg_cron with schema pg_catalog;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'fixmystay-expire-booking-holds') then
    perform cron.unschedule('fixmystay-expire-booking-holds');
  end if;
  perform cron.schedule(
    'fixmystay-expire-booking-holds',
    '* * * * *',
    'select public.expire_stale_booking_holds(500);'
  );
end;
$$;
