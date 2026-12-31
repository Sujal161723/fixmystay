create or replace function public.webhook_mark_razorpay_refund_processed(
 p_payment_id text,p_refund_id text,p_refund_amount_paise bigint,p_event_id text
) returns text language plpgsql security definer set search_path=''
as $$
declare v_attempt public.payment_attempts%rowtype; v_inserted text;
begin
 if p_event_id is null or length(trim(p_event_id))<5 then raise exception 'Missing Razorpay event id'; end if;
 select * into v_attempt from public.payment_attempts where provider_payment_id=p_payment_id for update;
 if not found then raise exception 'Unknown Razorpay payment for refund'; end if;
 if v_attempt.provider_refund_id is not null then
   if v_attempt.provider_refund_id=p_refund_id and v_attempt.status='refunded' then return 'refunded'; end if;
   raise exception 'Payment already has a different refund recorded';
 end if;
 if v_attempt.status<>'refund_required' then raise exception 'This payment is not awaiting refund'; end if;
 insert into public.razorpay_webhook_events(provider_event_id,event_type)
 values(p_event_id,'refund.processed')
 on conflict(provider_event_id) do nothing
 returning provider_event_id into v_inserted;
 if v_inserted is null then return 'duplicate_event'; end if;
 if p_refund_amount_paise<>v_attempt.amount_paise then
   insert into public.booking_events(booking_id,event_type,event_note,actor_user_id)
   values(v_attempt.booking_id,'partial_refund_received','A partial refund was reported by Razorpay. Manual reconciliation remains required.',null);
   return 'partial_refund_manual_review';
 end if;
 update public.payment_attempts set status='refunded',provider_refund_id=p_refund_id,refunded_at=now(),updated_at=now()
 where id=v_attempt.id;
 insert into public.booking_events(booking_id,event_type,event_note,actor_user_id)
 values(v_attempt.booking_id,'refund_processed','Full refund confirmed by signed Razorpay webhook.',null);
 return 'refunded';
end; $$;
revoke all on function public.webhook_mark_razorpay_refund_processed(text,text,bigint) from public,anon,authenticated;
revoke all on function public.webhook_mark_razorpay_refund_processed(text,text,bigint,text) from public,anon,authenticated;
grant execute on function public.webhook_mark_razorpay_refund_processed(text,text,bigint,text) to service_role;
