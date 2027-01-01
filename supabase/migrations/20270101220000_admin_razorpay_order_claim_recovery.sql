create table if not exists public.razorpay_order_claim_recovery_events (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  action text not null check (action in ('provider_order_attached','claim_released','manual_review_required')),
  provider_order_id text,
  provider_status text,
  provider_match_count integer not null default 0 check (provider_match_count >= 0),
  details jsonb not null default '{}'::jsonb,
  performed_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists razorpay_claim_recovery_events_booking_created_idx
  on public.razorpay_order_claim_recovery_events(booking_id, created_at desc);

alter table public.razorpay_order_claim_recovery_events enable row level security;
revoke all on public.razorpay_order_claim_recovery_events from public, anon, authenticated;
grant all on public.razorpay_order_claim_recovery_events to service_role;

create or replace function public.admin_list_stuck_razorpay_order_claims()
returns table (
  booking_id uuid,
  booking_code text,
  hotel_name text,
  guest_name text,
  booking_status text,
  amount_paise bigint,
  currency text,
  claim_created_at timestamptz,
  age_seconds bigint,
  hold_expires_at timestamptz,
  latest_action text,
  latest_action_at timestamptz,
  latest_provider_order_id text
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null or not exists (
    select 1 from public.user_roles ur
    where ur.user_id = auth.uid()
      and ur.role = 'super_admin'
      and ur.hotel_id is null
  ) then
    raise exception 'Super Admin access required' using errcode = '42501';
  end if;

  return query
  select
    c.booking_id,
    b.booking_code,
    h.name,
    b.guest_name,
    b.status::text,
    b.total_amount_paise,
    b.currency::text,
    c.created_at,
    greatest(0, floor(extract(epoch from (now() - c.created_at))))::bigint,
    b.hold_expires_at,
    ev.action,
    ev.created_at,
    ev.provider_order_id
  from public.razorpay_order_creation_claims c
  join public.bookings b on b.id = c.booking_id
  join public.hotels h on h.id = b.hotel_id
  left join lateral (
    select e.action, e.created_at, e.provider_order_id
    from public.razorpay_order_claim_recovery_events e
    where e.booking_id = c.booking_id
    order by e.created_at desc
    limit 1
  ) ev on true
  where c.created_at <= now() - interval '5 minutes'
  order by c.created_at asc;
end;
$function$;

revoke all on function public.admin_list_stuck_razorpay_order_claims() from public, anon;
grant execute on function public.admin_list_stuck_razorpay_order_claims() to authenticated;
