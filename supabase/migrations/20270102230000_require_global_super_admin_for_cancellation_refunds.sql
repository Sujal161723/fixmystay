-- Cancellation refund preparation is a platform-wide finance action.
-- Require a global Super Admin role, matching other platform finance RPCs.
create or replace function public.admin_prepare_cancellation_refund(p_cancellation_request_id uuid)
returns table(refund_operation_id uuid, provider_payment_id text, amount_paise bigint, currency text, idempotency_key text)
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_request public.booking_cancellation_requests%rowtype;
  v_booking public.bookings%rowtype;
  v_attempt public.payment_attempts%rowtype;
  v_operation public.refund_operations%rowtype;
begin
  if auth.uid() is null or not exists (
    select 1 from public.user_roles ur
    where ur.user_id = auth.uid() and ur.role::text = 'super_admin' and ur.hotel_id is null
  ) then
    raise exception 'Global Super Admin access required' using errcode = '42501';
  end if;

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

  if v_request.status <> 'under_review' then
    raise exception 'Only under-review requests can be approved for refund';
  end if;

  select * into v_booking from public.bookings
  where id = v_request.booking_id for update;
  if not found or v_booking.status not in ('confirmed','hold') then
    raise exception 'Booking is not eligible for cancellation refund';
  end if;

  select * into v_attempt from public.payment_attempts
  where booking_id = v_booking.id and status = 'captured'
    and provider = 'razorpay' and provider_payment_id is not null
  order by captured_at desc nulls last, created_at desc
  limit 1 for update;
  if not found then raise exception 'No captured Razorpay payment found'; end if;

  insert into public.refund_operations(
    cancellation_request_id, booking_id, payment_attempt_id,
    provider_payment_id, amount_paise, currency, idempotency_key, created_by
  ) values (
    v_request.id, v_booking.id, v_attempt.id,
    v_attempt.provider_payment_id, v_attempt.amount_paise, v_attempt.currency,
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
$function$;
