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

  insert into public.razorpay_webhook_events(provider_event_id,event_type)
  values(p_event_id,'refund.failed')
  on conflict(provider_event_id) do nothing
  returning provider_event_id into v_inserted;
  if v_inserted is null then return 'duplicate_event'; end if;

  -- A retry clears provider_refund_id on the active operation. Historical IDs
  -- must still be recognized during that gap, before the new provider ID is saved.
  if exists (
    select 1 from public.refund_operation_attempt_history h
    where h.refund_operation_id = v_operation.id
      and h.provider_refund_id = p_refund_id
  ) then
    return 'stale_failed_event_ignored';
  end if;
  -- A delayed failure for a different active provider refund must not fail this attempt.
  if v_operation.provider_refund_id is not null and v_operation.provider_refund_id <> p_refund_id then
    return 'stale_failed_event_ignored';
  end if;
  if v_operation.status in ('processed','partial_manual_review') then
    return 'stale_failed_event_ignored';
  end if;
  if v_operation.status = 'failed' and v_operation.provider_refund_id = p_refund_id then
    return 'refund_failed_manual_review';
  end if;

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

create or replace function public.webhook_mark_razorpay_refund_processed(
 p_payment_id text,p_refund_id text,p_refund_amount_paise bigint,p_event_id text
) returns text language plpgsql security definer set search_path=''
as $$
declare
 v_attempt public.payment_attempts%rowtype;
 v_operation public.refund_operations%rowtype;
 v_inserted text;
 v_existing_amount bigint;
 v_total_refunded bigint;
begin
 if p_event_id is null or length(trim(p_event_id))<5
  or p_refund_id is null or trim(p_refund_id)=''
  or p_refund_amount_paise is null or p_refund_amount_paise<=0 then
  raise exception 'Invalid Razorpay refund event';
 end if;
 select * into v_attempt from public.payment_attempts
 where provider_payment_id=p_payment_id for update;
 if not found then raise exception 'Unknown Razorpay payment for refund'; end if;
 select * into v_operation from public.refund_operations
 where payment_attempt_id=v_attempt.id for update;
 if not found then raise exception 'No approved refund operation exists for this payment'; end if;
 if v_attempt.status not in ('refund_required','refunded') then
  raise exception 'Payment is not in a refundable state';
 end if;
 if p_refund_amount_paise>v_attempt.amount_paise then
  raise exception 'Refund amount exceeds captured payment amount';
 end if;

 -- A prior failed attempt is archived before a retry. Its late processed webhook
 -- must not be counted against the new attempt or complete the new cancellation.
 if exists (
  select 1 from public.refund_operation_attempt_history h
  where h.refund_operation_id=v_operation.id
    and h.provider_refund_id=p_refund_id
 ) then
  insert into public.razorpay_webhook_events(provider_event_id,event_type)
  values(p_event_id,'refund.processed')
  on conflict(provider_event_id) do nothing;
  return 'stale_historical_refund_event';
 end if;

 -- If the active attempt already has a provider ID, a different ID is not this attempt.
 if v_operation.provider_refund_id is not null and v_operation.provider_refund_id<>p_refund_id then
  insert into public.razorpay_webhook_events(provider_event_id,event_type)
  values(p_event_id,'refund.processed')
  on conflict(provider_event_id) do nothing;
  return 'stale_historical_refund_event';
 end if;

 insert into public.razorpay_webhook_events(provider_event_id,event_type)
 values(p_event_id,'refund.processed')
 on conflict(provider_event_id) do nothing
 returning provider_event_id into v_inserted;
 if v_inserted is null then return 'duplicate_event'; end if;

 select amount_paise into v_existing_amount
 from public.razorpay_refund_ledger where provider_refund_id=p_refund_id;
 if found then
  if v_existing_amount<>p_refund_amount_paise then
   raise exception 'Provider refund ID was previously recorded with a different amount';
  end if;
  return 'duplicate_refund';
 end if;

 select coalesce(sum(amount_paise),0)::bigint into v_total_refunded
 from public.razorpay_refund_ledger where refund_operation_id=v_operation.id;
 if v_total_refunded+p_refund_amount_paise>v_operation.amount_paise then
  raise exception 'Cumulative refunds exceed the approved refund amount';
 end if;

 insert into public.razorpay_refund_ledger(
  refund_operation_id,payment_attempt_id,provider_refund_id,provider_event_id,amount_paise
 ) values(v_operation.id,v_attempt.id,p_refund_id,p_event_id,p_refund_amount_paise);
 v_total_refunded:=v_total_refunded+p_refund_amount_paise;

 if v_total_refunded=v_operation.amount_paise then
  update public.refund_operations set status='processed',updated_at=now()
   where id=v_operation.id;
  update public.payment_attempts set status='refunded',
   provider_refund_id=p_refund_id,refunded_at=now(),updated_at=now()
   where id=v_attempt.id;
  update public.bookings set status='refunded',updated_at=now()
   where id=v_attempt.booking_id and status in ('confirmed','hold');
  update public.booking_cancellation_requests set status='completed',updated_at=now()
   where id=v_operation.cancellation_request_id;
  insert into public.booking_events(booking_id,event_type,event_note,actor_user_id)
   values(v_attempt.booking_id,'refund_processed',
    'Approved refund total confirmed by one or more signed Razorpay refund events.',null);
  return 'refunded';
 end if;

 update public.refund_operations set status='partial_manual_review',updated_at=now()
  where id=v_operation.id;
 insert into public.booking_events(booking_id,event_type,event_note,actor_user_id)
  values(v_attempt.booking_id,'partial_refund_received',
   'Razorpay partial refund recorded. Cumulative refunded amount: '
   ||v_total_refunded::text||' paise of approved '||v_operation.amount_paise::text
   ||' paise. Remaining amount requires finance review.',null);
 return 'partial_refund_recorded';
end;
$$;
revoke all on function public.webhook_mark_razorpay_refund_processed(text,text,bigint,text) from public,anon,authenticated;
grant execute on function public.webhook_mark_razorpay_refund_processed(text,text,bigint,text) to service_role;
