-- A repeated provider refund ID is idempotent only when it belongs to
-- the same approved refund operation/payment and has the same amount.
create or replace function public.webhook_mark_razorpay_refund_processed(
 p_payment_id text,p_refund_id text,p_refund_amount_paise bigint,p_event_id text
)
returns text
language plpgsql
security definer
set search_path=''
as $$
declare
 v_attempt public.payment_attempts%rowtype;
 v_operation public.refund_operations%rowtype;
 v_inserted text;
 v_existing_amount bigint;
 v_existing_operation_id uuid;
 v_existing_attempt_id uuid;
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
 where payment_attempt_id=v_attempt.id
 order by created_at desc limit 1 for update;
 if not found then raise exception 'No approved refund operation exists for this payment'; end if;

 if v_attempt.status not in ('refund_required','refunded') then
  raise exception 'Payment is not in a refundable state';
 end if;
 if p_refund_amount_paise>v_attempt.amount_paise then
  raise exception 'Refund amount exceeds captured payment amount';
 end if;

 -- A retry archives the prior provider refund ID. Late processed events for that
 -- archived attempt must not be attached to the currently active retry.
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

 -- A different active provider refund ID belongs to another attempt.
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

 select amount_paise,refund_operation_id,payment_attempt_id
 into v_existing_amount,v_existing_operation_id,v_existing_attempt_id
 from public.razorpay_refund_ledger
 where provider_refund_id=p_refund_id;

 if found then
  if v_existing_amount<>p_refund_amount_paise
   or v_existing_operation_id<>v_operation.id
   or v_existing_attempt_id<>v_attempt.id then
   raise exception 'Provider refund ID is already linked to a different amount or payment operation';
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
