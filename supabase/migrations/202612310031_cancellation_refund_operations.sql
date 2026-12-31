create table if not exists public.refund_operations (
  id uuid primary key default gen_random_uuid(),
  cancellation_request_id uuid not null unique references public.booking_cancellation_requests(id) on delete restrict,
  booking_id uuid not null references public.bookings(id) on delete restrict,
  payment_attempt_id uuid not null references public.payment_attempts(id) on delete restrict,
  provider_payment_id text not null,
  amount_paise bigint not null check (amount_paise > 0),
  currency text not null,
  idempotency_key text not null unique,
  provider_refund_id text unique,
  status text not null default 'initiated' check (status in ('initiated','processed','partial_manual_review','failed')),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.refund_operations enable row level security;
revoke all on public.refund_operations from anon, authenticated;
grant select, insert, update on public.refund_operations to service_role;

create or replace function public.admin_prepare_cancellation_refund(p_cancellation_request_id uuid)
returns table(refund_operation_id uuid, provider_payment_id text, amount_paise bigint, currency text, idempotency_key text)
language plpgsql security definer set search_path = ''
as $$
declare
  v_request public.booking_cancellation_requests%rowtype;
  v_booking public.bookings%rowtype;
  v_attempt public.payment_attempts%rowtype;
  v_operation public.refund_operations%rowtype;
begin
  if auth.uid() is null or not exists (
    select 1 from public.user_roles ur
    where ur.user_id = auth.uid() and ur.role::text = 'super_admin'
  ) then raise exception 'Super Admin access required' using errcode = '42501'; end if;

  select * into v_request from public.booking_cancellation_requests
  where id = p_cancellation_request_id for update;
  if not found then raise exception 'Cancellation request not found'; end if;

  select * into v_operation from public.refund_operations
  where cancellation_request_id = p_cancellation_request_id;
  if found then
    return query select v_operation.id, v_operation.provider_payment_id,
      v_operation.amount_paise, v_operation.currency, v_operation.idempotency_key;
    return;
  end if;
  if v_request.status <> 'under_review' then raise exception 'Only under-review requests can be approved for refund'; end if;

  select * into v_booking from public.bookings where id = v_request.booking_id for update;
  if not found or v_booking.status not in ('confirmed','hold') then raise exception 'Booking is not eligible for cancellation refund'; end if;

  select * into v_attempt from public.payment_attempts
  where booking_id = v_booking.id and status = 'captured'
    and provider = 'razorpay' and provider_payment_id is not null
  order by captured_at desc nulls last, created_at desc limit 1 for update;
  if not found then raise exception 'No captured Razorpay payment found'; end if;

  insert into public.refund_operations(
    cancellation_request_id, booking_id, payment_attempt_id, provider_payment_id,
    amount_paise, currency, idempotency_key, created_by
  ) values (
    v_request.id, v_booking.id, v_attempt.id, v_attempt.provider_payment_id,
    v_attempt.amount_paise, v_attempt.currency,
    'cancel_' || replace(v_request.id::text, '-', ''), auth.uid()
  ) returning * into v_operation;

  update public.booking_cancellation_requests
  set status = 'approved_pending_refund', reviewed_by = auth.uid(),
      reviewed_at = now(), updated_at = now()
  where id = v_request.id;
  update public.payment_attempts set status = 'refund_required', updated_at = now()
  where id = v_attempt.id;
  insert into public.booking_events(booking_id,event_type,event_note,actor_user_id)
  values(v_booking.id,'refund_initiated','Super Admin approved cancellation; full refund initiation requested.',auth.uid());

  return query select v_operation.id, v_operation.provider_payment_id,
    v_operation.amount_paise, v_operation.currency, v_operation.idempotency_key;
end;
$$;
revoke all on function public.admin_prepare_cancellation_refund(uuid) from public, anon;
grant execute on function public.admin_prepare_cancellation_refund(uuid) to authenticated;

create or replace function public.webhook_mark_razorpay_refund_processed(
  p_payment_id text, p_refund_id text, p_refund_amount_paise bigint, p_event_id text
) returns text language plpgsql security definer set search_path = ''
as $$
declare
  v_attempt public.payment_attempts%rowtype;
  v_inserted text;
  v_operation public.refund_operations%rowtype;
begin
  if p_event_id is null or length(trim(p_event_id)) < 5 then raise exception 'Missing Razorpay event id'; end if;
  select * into v_attempt from public.payment_attempts
  where provider_payment_id = p_payment_id for update;
  if not found then raise exception 'Unknown Razorpay payment for refund'; end if;

  insert into public.razorpay_webhook_events(provider_event_id,event_type)
  values(p_event_id,'refund.processed')
  on conflict(provider_event_id) do nothing returning provider_event_id into v_inserted;
  if v_inserted is null then return 'duplicate_event'; end if;

  select * into v_operation from public.refund_operations
  where payment_attempt_id = v_attempt.id for update;
  if v_attempt.provider_refund_id is not null then
    if v_attempt.provider_refund_id = p_refund_id and v_attempt.status = 'refunded' then return 'refunded'; end if;
    raise exception 'Payment already has a different refund recorded';
  end if;
  if v_attempt.status <> 'refund_required' then raise exception 'This payment is not awaiting refund'; end if;

  if p_refund_amount_paise <> v_attempt.amount_paise then
    if v_operation.id is not null then
      update public.refund_operations set provider_refund_id=p_refund_id,
        status='partial_manual_review', updated_at=now() where id=v_operation.id;
    end if;
    insert into public.booking_events(booking_id,event_type,event_note,actor_user_id)
    values(v_attempt.booking_id,'partial_refund_received','A partial refund was reported by Razorpay. Manual reconciliation remains required.',null);
    return 'partial_refund_manual_review';
  end if;

  update public.payment_attempts set status='refunded',provider_refund_id=p_refund_id,
    refunded_at=now(),updated_at=now() where id=v_attempt.id;
  update public.bookings set status='refunded',updated_at=now()
    where id=v_attempt.booking_id and status in ('confirmed','hold');
  if v_operation.id is not null then
    update public.refund_operations set provider_refund_id=p_refund_id,
      status='processed',updated_at=now() where id=v_operation.id;
    update public.booking_cancellation_requests set status='completed',updated_at=now()
      where id=v_operation.cancellation_request_id;
  end if;
  insert into public.booking_events(booking_id,event_type,event_note,actor_user_id)
  values(v_attempt.booking_id,'refund_processed','Full refund confirmed by signed Razorpay webhook.',null);
  return 'refunded';
end;
$$;
revoke all on function public.webhook_mark_razorpay_refund_processed(text,text,bigint,text) from public, anon, authenticated;
grant execute on function public.webhook_mark_razorpay_refund_processed(text,text,bigint,text) to service_role;
