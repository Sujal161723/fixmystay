-- Preserve eligibility for repeated retries of late-capture recovery operations.
-- Each retry receives a late_retry_ key, while its original late_capture_ key
-- remains in refund_operation_attempt_history.
-- Generalize failed refund retries to cancellation and late-capture recovery.
-- Only provider-confirmed failed refunds can be retried; historical provider IDs
-- remain archived so delayed webhooks cannot attach to the new attempt.
create or replace function public.admin_retry_failed_refund_operation(p_refund_operation_id uuid)
returns table(refund_operation_id uuid, idempotency_key text, provider_payment_id text, amount_paise bigint)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_operation public.refund_operations%rowtype;
  v_attempt public.payment_attempts%rowtype;
  v_request public.booking_cancellation_requests%rowtype;
  v_booking public.bookings%rowtype;
  v_new_key text;
begin
  if auth.uid() is null or not exists (
    select 1 from public.user_roles ur
    where ur.user_id = auth.uid() and ur.role::text = 'super_admin' and ur.hotel_id is null
  ) then
    raise exception 'Global Super Admin access required' using errcode = '42501';
  end if;

  select * into v_operation from public.refund_operations
  where id = p_refund_operation_id for update;
  if not found then raise exception 'Refund operation not found'; end if;
  if v_operation.status <> 'failed' or v_operation.provider_refund_id is null then
    raise exception 'Only provider-confirmed failed refunds can be retried';
  end if;

  select * into v_attempt from public.payment_attempts
  where id = v_operation.payment_attempt_id for update;
  if not found or v_attempt.status <> 'refund_required'
     or v_attempt.provider_payment_id <> v_operation.provider_payment_id then
    raise exception 'Payment attempt is not in a safe retry state';
  end if;

  select * into v_booking from public.bookings
  where id = v_operation.booking_id for update;
  if not found then raise exception 'Booking not found'; end if;

  if v_operation.cancellation_request_id is not null then
    select * into v_request from public.booking_cancellation_requests
    where id = v_operation.cancellation_request_id for update;
    if not found or v_request.status <> 'approved_pending_refund' then
      raise exception 'Cancellation request is not awaiting refund';
    end if;
  else
    if v_operation.idempotency_key not like 'late_%'
       or v_booking.status not in ('expired','hold') then
      raise exception 'Only an approved late-capture recovery can use this retry path';
    end if;
  end if;

  insert into public.refund_operation_attempt_history(
    refund_operation_id, provider_refund_id, idempotency_key, amount_paise, status
  ) values (
    v_operation.id, v_operation.provider_refund_id, v_operation.idempotency_key,
    v_operation.amount_paise, 'failed'
  );

  v_new_key := case
    when v_operation.cancellation_request_id is null
      then 'late_retry_' || replace(gen_random_uuid()::text, '-', '')
    else 'cancel_retry_' || replace(gen_random_uuid()::text, '-', '')
  end;

  update public.refund_operations set
    provider_refund_id = null,
    idempotency_key = v_new_key,
    status = 'initiated',
    updated_at = now()
  where id = v_operation.id;

  insert into public.booking_events(booking_id,event_type,event_note,actor_user_id)
  values(v_operation.booking_id,'refund_initiated',
    case when v_operation.cancellation_request_id is null
      then 'Global Super Admin authorized a new late-capture refund attempt after the previous Razorpay refund was confirmed failed. Previous provider reference preserved in attempt history.'
      else 'Global Super Admin authorized a new cancellation refund attempt after the previous Razorpay refund was confirmed failed. Previous provider reference preserved in attempt history.'
    end,
    auth.uid());

  return query select v_operation.id, v_new_key, v_operation.provider_payment_id, v_operation.amount_paise;
end;
$function$;

revoke all on function public.admin_retry_failed_refund_operation(uuid) from public, anon;
grant execute on function public.admin_retry_failed_refund_operation(uuid) to authenticated;
