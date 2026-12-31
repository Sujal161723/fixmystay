-- Persist refund references and reconcile only full refunds automatically.
alter table public.payment_attempts
 add column if not exists provider_refund_id text,
 add column if not exists refunded_at timestamptz;
create unique index if not exists payment_attempts_provider_refund_id_uidx
 on public.payment_attempts(provider_refund_id) where provider_refund_id is not null;
create or replace function public.webhook_mark_razorpay_refund_processed(
 p_payment_id text,p_refund_id text,p_refund_amount_paise bigint
) returns text language plpgsql security definer set search_path=''
as $$
declare v_attempt public.payment_attempts%rowtype;
begin
 select * into v_attempt from public.payment_attempts where provider_payment_id=p_payment_id for update;
 if not found then raise exception 'Unknown Razorpay payment for refund'; end if;
 if v_attempt.provider_refund_id is not null then
   if v_attempt.provider_refund_id=p_refund_id and v_attempt.status='refunded' then return 'refunded'; end if;
   raise exception 'Payment already has a different refund recorded';
 end if;
 if v_attempt.status<>'refund_required' then raise exception 'This payment is not awaiting refund'; end if;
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
grant execute on function public.webhook_mark_razorpay_refund_processed(text,text,bigint) to service_role;
