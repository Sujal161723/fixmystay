-- Razorpay payment attempts and server-verified booking confirmation.
create table if not exists public.payment_attempts (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete restrict,
  customer_user_id uuid not null references auth.users(id) on delete restrict,
  provider text not null default 'razorpay' check (provider = 'razorpay'),
  provider_order_id text not null unique,
  provider_payment_id text unique,
  amount_paise bigint not null check (amount_paise > 0),
  currency text not null default 'INR',
  status text not null default 'created'
    check (status in ('created','captured','failed','refund_required','refunded')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  captured_at timestamptz
);
create unique index if not exists payment_attempts_one_created_per_booking
  on public.payment_attempts(booking_id) where status = 'created';
alter table public.payment_attempts enable row level security;
revoke all on public.payment_attempts from anon, authenticated;
grant all on public.payment_attempts to service_role;

create or replace function public.customer_prepare_razorpay_payment(p_booking_id uuid)
returns table (booking_id uuid, booking_code text, amount_paise bigint, currency text, customer_email text, customer_name text, customer_phone text, existing_order_id text)
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  return query
  select b.id, b.booking_code, b.total_amount_paise, b.currency::text,
         u.email, b.guest_name, b.guest_phone,
         (select pa.provider_order_id from public.payment_attempts pa
          where pa.booking_id=b.id and pa.status='created' order by pa.created_at desc limit 1)
  from public.bookings b
  join auth.users u on u.id=b.customer_user_id
  where b.id=p_booking_id and b.customer_user_id=auth.uid()
    and b.status='hold' and b.hold_expires_at > now();
  if not found then raise exception 'Booking hold expired or is not payable'; end if;
end;
$$;

create or replace function public.customer_attach_razorpay_order(
  p_booking_id uuid, p_order_id text, p_amount_paise bigint, p_currency text
)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_booking public.bookings%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into v_booking from public.bookings
    where id=p_booking_id and customer_user_id=auth.uid() for update;
  if not found or v_booking.status <> 'hold' or v_booking.hold_expires_at <= now() then
    raise exception 'Booking hold expired or is not payable';
  end if;
  if p_order_id !~ '^order_[A-Za-z0-9]+$' or p_amount_paise <> v_booking.total_amount_paise
     or upper(p_currency) <> upper(v_booking.currency::text) then
    raise exception 'Payment order details do not match booking';
  end if;
  insert into public.payment_attempts(booking_id,customer_user_id,provider_order_id,amount_paise,currency)
  values(v_booking.id,auth.uid(),p_order_id,p_amount_paise,upper(p_currency));
end;
$$;

create or replace function public.webhook_confirm_razorpay_payment(
  p_order_id text, p_payment_id text, p_amount_paise bigint, p_currency text
)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  v_attempt public.payment_attempts%rowtype;
  v_booking public.bookings%rowtype;
begin
  select * into v_attempt from public.payment_attempts
    where provider_order_id=p_order_id for update;
  if not found then raise exception 'Unknown Razorpay order'; end if;
  if v_attempt.provider_payment_id is not null then
    if v_attempt.provider_payment_id=p_payment_id and v_attempt.status in ('captured','refund_required','refunded') then
      return v_attempt.status;
    end if;
    raise exception 'Payment order already linked to another payment';
  end if;
  if p_amount_paise <> v_attempt.amount_paise or upper(p_currency) <> upper(v_attempt.currency) then
    raise exception 'Captured amount or currency mismatch';
  end if;
  select * into v_booking from public.bookings where id=v_attempt.booking_id for update;
  update public.payment_attempts set provider_payment_id=p_payment_id,
    status=case when v_booking.status='hold' and v_booking.hold_expires_at > now()
      then 'captured' else 'refund_required' end,
    captured_at=now(), updated_at=now()
    where id=v_attempt.id;
  if v_booking.status='hold' and v_booking.hold_expires_at > now() then
    update public.bookings set status='confirmed', hold_expires_at=null,
      payment_reference=p_payment_id, updated_at=now()
      where id=v_booking.id;
    insert into public.booking_events(booking_id,event_type,event_note,actor_user_id)
      values(v_booking.id,'payment_captured','Razorpay payment verified by signed webhook; booking confirmed.',null);
    return 'captured';
  end if;
  insert into public.booking_events(booking_id,event_type,event_note,actor_user_id)
    values(v_booking.id,'payment_captured_late','Payment captured after booking hold expired. Refund/manual reconciliation required.',null);
  return 'refund_required';
end;
$$;

revoke all on function public.customer_prepare_razorpay_payment(uuid) from public, anon;
revoke all on function public.customer_attach_razorpay_order(uuid,text,bigint,text) from public, anon;
revoke all on function public.webhook_confirm_razorpay_payment(text,text,bigint,text) from public, anon, authenticated;
grant execute on function public.customer_prepare_razorpay_payment(uuid) to authenticated;
grant execute on function public.customer_attach_razorpay_order(uuid,text,bigint,text) to authenticated;
grant execute on function public.webhook_confirm_razorpay_payment(text,text,bigint,text) to service_role;
