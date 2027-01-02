-- Allow a separately approved recovery operation for a captured payment
-- whose booking hold expired before payment confirmation.
alter table public.refund_operations
  alter column cancellation_request_id drop not null;

create or replace function public.admin_prepare_late_payment_refund(p_payment_attempt_id uuid)
returns table(refund_operation_id uuid, provider_payment_id text, amount_paise bigint, currency text, idempotency_key text)
language plpgsql security definer set search_path = ''
as $$
declare
  v_attempt public.payment_attempts%rowtype;
  v_booking public.bookings%rowtype;
  v_operation public.refund_operations%rowtype;
begin
  if auth.uid() is null or not exists (
    select 1 from public.user_roles ur
    where ur.user_id = auth.uid() and ur.role::text = 'super_admin' and ur.hotel_id is null
  ) then
    raise exception 'Global Super Admin access required' using errcode = '42501';
  end if;

  select * into v_attempt from public.payment_attempts
  where id = p_payment_attempt_id for update;
  if not found then raise exception 'Payment attempt not found'; end if;
  if v_attempt.provider <> 'razorpay' or v_attempt.status <> 'refund_required'
     or v_attempt.provider_payment_id is null then
    raise exception 'Only captured late Razorpay payments awaiting refund can be recovered';
  end if;

  select * into v_booking from public.bookings where id = v_attempt.booking_id for update;
  if not found then raise exception 'Booking not found'; end if;
  if v_booking.status not in ('expired','hold') then
    raise exception 'Booking state is not eligible for late-payment recovery';
  end if;

  select * into v_operation from public.refund_operations
  where payment_attempt_id = v_attempt.id for update;
  if found then
    if v_operation.cancellation_request_id is not null then
      raise exception 'Payment already belongs to a cancellation refund workflow';
    end if;
    return query select v_operation.id, v_operation.provider_payment_id,
      v_operation.amount_paise, v_operation.currency, v_operation.idempotency_key;
    return;
  end if;

  if exists (
    select 1 from public.refund_operations ro
    where ro.provider_payment_id = v_attempt.provider_payment_id
  ) then
    raise exception 'A refund operation already exists for this provider payment';
  end if;

  insert into public.refund_operations(
    cancellation_request_id, booking_id, payment_attempt_id, provider_payment_id,
    amount_paise, currency, idempotency_key, created_by
  ) values (
    null, v_booking.id, v_attempt.id, v_attempt.provider_payment_id,
    v_attempt.amount_paise, v_attempt.currency,
    'late_capture_' || replace(v_attempt.id::text, '-', ''), auth.uid()
  ) returning * into v_operation;

  insert into public.booking_events(booking_id,event_type,event_note,actor_user_id)
  values(v_booking.id,'late_payment_refund_approved',
    'Global Super Admin approved recovery of a payment captured after booking hold expiry.',auth.uid());

  return query select v_operation.id, v_operation.provider_payment_id,
    v_operation.amount_paise, v_operation.currency, v_operation.idempotency_key;
end;
$$;
revoke all on function public.admin_prepare_late_payment_refund(uuid) from public, anon;
grant execute on function public.admin_prepare_late_payment_refund(uuid) to authenticated;

create or replace function public.admin_list_refund_operations()
returns table(
  id uuid, cancellation_request_id uuid, booking_id uuid, payment_attempt_id uuid,
  provider_payment_id text, amount_paise bigint, currency text, provider_refund_id text,
  status text, created_at timestamptz, updated_at timestamptz, booking_code text,
  hotel_name text, cancellation_reason text, cancellation_status text
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.user_roles ur
    where ur.user_id = auth.uid() and ur.role::text = 'super_admin' and ur.hotel_id is null
  ) then raise exception 'Global Super Admin access required'; end if;

  return query
  select ro.id, ro.cancellation_request_id, ro.booking_id, ro.payment_attempt_id,
    ro.provider_payment_id, ro.amount_paise, ro.currency, ro.provider_refund_id,
    ro.status, ro.created_at, ro.updated_at, b.booking_code, h.name,
    coalesce(cr.reason, 'Late payment captured after booking hold expiry'),
    coalesce(cr.status, 'late_payment_recovery')
  from public.refund_operations ro
  join public.bookings b on b.id = ro.booking_id
  join public.hotels h on h.id = b.hotel_id
  left join public.booking_cancellation_requests cr on cr.id = ro.cancellation_request_id
  order by ro.created_at desc limit 100;
end;
$$;
revoke all on function public.admin_list_refund_operations() from public, anon;
grant execute on function public.admin_list_refund_operations() to authenticated;

create or replace function public.admin_list_late_payment_refund_candidates()
returns table(
  payment_attempt_id uuid, booking_id uuid, booking_code text, hotel_name text,
  provider_payment_id text, amount_paise bigint, currency text, captured_at timestamptz,
  booking_status text, existing_refund_operation_id uuid
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.user_roles ur
    where ur.user_id = auth.uid() and ur.role::text = 'super_admin' and ur.hotel_id is null
  ) then raise exception 'Global Super Admin access required'; end if;
  return query
  select pa.id, b.id, b.booking_code, h.name, pa.provider_payment_id,
    pa.amount_paise, pa.currency, pa.captured_at, b.status::text, ro.id
  from public.payment_attempts pa
  join public.bookings b on b.id = pa.booking_id
  join public.hotels h on h.id = b.hotel_id
  left join public.refund_operations ro on ro.payment_attempt_id = pa.id
  where pa.provider = 'razorpay' and pa.status = 'refund_required'
    and pa.provider_payment_id is not null
  order by pa.captured_at desc nulls last, pa.created_at desc
  limit 100;
end;
$$;
revoke all on function public.admin_list_late_payment_refund_candidates() from public, anon;
grant execute on function public.admin_list_late_payment_refund_candidates() to authenticated;
