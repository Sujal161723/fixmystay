create table if not exists public.razorpay_order_creation_claims (
  booking_id uuid primary key references public.bookings(id) on delete cascade,
  customer_user_id uuid not null references auth.users(id) on delete restrict,
  claim_token uuid not null unique default gen_random_uuid(),
  created_at timestamptz not null default now()
);
alter table public.razorpay_order_creation_claims enable row level security;
revoke all on public.razorpay_order_creation_claims from public, anon, authenticated;
grant all on public.razorpay_order_creation_claims to service_role;

create or replace function public.customer_claim_razorpay_order_creation(p_booking_id uuid)
returns table (
  booking_id uuid, booking_code text, amount_paise bigint, currency text,
  customer_email text, customer_name text, customer_phone text,
  existing_order_id text, claim_token uuid, creation_in_progress boolean
)
language plpgsql security definer set search_path = ''
as $function$
declare
  v_booking public.bookings%rowtype;
  v_order text;
  v_token uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into v_booking from public.bookings
    where id = p_booking_id and customer_user_id = auth.uid()
    for update;
  if not found or v_booking.status <> 'hold' or v_booking.hold_expires_at <= now() then
    raise exception 'Booking hold expired or is not payable';
  end if;

  select pa.provider_order_id into v_order
    from public.payment_attempts pa
    where pa.booking_id = v_booking.id and pa.status = 'created'
    order by pa.created_at desc limit 1;
  if v_order is not null then
    return query select v_booking.id, v_booking.booking_code, v_booking.total_amount_paise,
      v_booking.currency::text, (select u.email from auth.users u where u.id = auth.uid()),
      v_booking.guest_name, v_booking.guest_phone, v_order, null::uuid, false;
    return;
  end if;

  insert into public.razorpay_order_creation_claims(booking_id, customer_user_id)
    values (v_booking.id, auth.uid())
    on conflict (booking_id) do nothing
    returning razorpay_order_creation_claims.claim_token into v_token;

  if v_token is null then
    return query select v_booking.id, v_booking.booking_code, v_booking.total_amount_paise,
      v_booking.currency::text, (select u.email from auth.users u where u.id = auth.uid()),
      v_booking.guest_name, v_booking.guest_phone, null::text, null::uuid, true;
    return;
  end if;

  return query select v_booking.id, v_booking.booking_code, v_booking.total_amount_paise,
    v_booking.currency::text, (select u.email from auth.users u where u.id = auth.uid()),
    v_booking.guest_name, v_booking.guest_phone, null::text, v_token, false;
end;
$function$;

create or replace function public.customer_attach_razorpay_order(
  p_booking_id uuid, p_customer_user_id uuid, p_order_id text,
  p_amount_paise bigint, p_currency text, p_claim_token uuid
)
returns void language plpgsql security definer set search_path = ''
as $function$
declare v_booking public.bookings%rowtype;
begin
  select * into v_booking from public.bookings
    where id = p_booking_id and customer_user_id = p_customer_user_id for update;
  if not found or v_booking.status <> 'hold' or v_booking.hold_expires_at <= now() then
    raise exception 'Booking hold expired or is not payable';
  end if;
  if p_order_id !~ '^order_[A-Za-z0-9]+$' or p_amount_paise <> v_booking.total_amount_paise
     or upper(p_currency) <> upper(v_booking.currency::text) then
    raise exception 'Payment order details do not match booking';
  end if;
  if not exists (
    select 1 from public.razorpay_order_creation_claims c
    where c.booking_id = p_booking_id
      and c.customer_user_id = p_customer_user_id
      and c.claim_token = p_claim_token
  ) then
    raise exception 'Payment order creation claim is missing or invalid';
  end if;
  insert into public.payment_attempts(booking_id,customer_user_id,provider_order_id,amount_paise,currency)
    values(v_booking.id,p_customer_user_id,p_order_id,p_amount_paise,upper(p_currency));
  delete from public.razorpay_order_creation_claims
    where booking_id = p_booking_id and claim_token = p_claim_token;
end;
$function$;

create or replace function public.customer_release_razorpay_order_claim(
  p_booking_id uuid, p_claim_token uuid
)
returns boolean language plpgsql security definer set search_path = ''
as $function$
declare v_deleted integer;
begin
  delete from public.razorpay_order_creation_claims
    where booking_id = p_booking_id and claim_token = p_claim_token;
  get diagnostics v_deleted = row_count;
  return v_deleted = 1;
end;
$function$;

revoke all on function public.customer_claim_razorpay_order_creation(uuid) from public, anon;
grant execute on function public.customer_claim_razorpay_order_creation(uuid) to authenticated;
revoke all on function public.customer_attach_razorpay_order(uuid,uuid,text,bigint,text,uuid) from public, anon, authenticated;
grant execute on function public.customer_attach_razorpay_order(uuid,uuid,text,bigint,text,uuid) to service_role;
revoke all on function public.customer_release_razorpay_order_claim(uuid,uuid) from public, anon, authenticated;
grant execute on function public.customer_release_razorpay_order_claim(uuid,uuid) to service_role;
