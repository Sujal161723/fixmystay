-- Prevent stale or mismatched refund.failed events from failing a newer refund attempt.
create or replace function public.webhook_mark_razorpay_refund_failed(
  p_payment_id text, p_refund_id text, p_event_id text, p_failure_reason text
) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_attempt public.payment_attempts%rowtype;
  v_operation public.refund_operations%rowtype;
  v_inserted text;
begin
  if p_event_id is null or length(trim(p_event_id)) < 5 then
    raise exception 'Missing Razorpay event id';
  end if;
  if p_refund_id is null or length(trim(p_refund_id)) < 5 then
    raise exception 'Missing Razorpay refund id';
  end if;
  if p_payment_id is null or length(trim(p_payment_id)) < 5 then
    raise exception 'Missing Razorpay payment id';
  end if;

  select * into v_attempt from public.payment_attempts
  where provider_payment_id = p_payment_id for update;
  if not found then raise exception 'Unknown Razorpay payment for failed refund'; end if;

  select * into v_operation from public.refund_operations
  where payment_attempt_id = v_attempt.id
  order by created_at desc limit 1 for update;
  if v_operation.id is null then raise exception 'No cancellation refund operation exists for this payment'; end if;

  -- A delayed failure for an older provider refund must never fail the current attempt.
  if v_operation.provider_refund_id is not null and v_operation.provider_refund_id <> p_refund_id then
    raise exception 'Failed refund ID does not match the active refund operation';
  end if;
  if v_operation.status = 'processed' then
    raise exception 'A processed refund cannot be changed to failed';
  end if;
  if v_operation.status = 'partial_manual_review' then
    raise exception 'A partial refund is already in manual review';
  end if;
  if v_operation.status = 'failed' and v_operation.provider_refund_id = p_refund_id then
    return 'refund_failed_manual_review';
  end if;

  insert into public.razorpay_webhook_events(provider_event_id,event_type)
  values(p_event_id,'refund.failed')
  on conflict(provider_event_id) do nothing
  returning provider_event_id into v_inserted;
  if v_inserted is null then return 'duplicate_event'; end if;

  update public.refund_operations set provider_refund_id = coalesce(provider_refund_id,p_refund_id),
    status = 'failed', updated_at = now() where id = v_operation.id;
  update public.booking_cancellation_requests set
    partner_note = left('Razorpay reported refund failure. Manual review is required before retrying. ' || coalesce(p_failure_reason,''),500),
    updated_at = now() where id = v_operation.cancellation_request_id;
  insert into public.booking_events(booking_id,event_type,event_note,actor_user_id)
  values(v_attempt.booking_id,'refund_failed','Razorpay reported that the refund failed. Admin review is required; booking remains active.',null);
  return 'refund_failed_manual_review';
end;
$$;
revoke all on function public.webhook_mark_razorpay_refund_failed(text,text,text,text) from public, anon, authenticated;
grant execute on function public.webhook_mark_razorpay_refund_failed(text,text,text,text) to service_role;
