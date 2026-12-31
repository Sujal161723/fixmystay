-- Mark verified Razorpay payment.failed webhook events without trusting browser callbacks.
create or replace function public.webhook_mark_razorpay_payment_failed(
 p_order_id text,p_payment_id text,p_amount_paise bigint,p_currency text
) returns text
language plpgsql security definer set search_path=''
as $$
declare v_attempt public.payment_attempts%rowtype;
begin
 select * into v_attempt from public.payment_attempts where provider_order_id=p_order_id for update;
 if not found then raise exception 'Unknown Razorpay order'; end if;
 if v_attempt.provider_payment_id is not null then
   if v_attempt.provider_payment_id=p_payment_id and v_attempt.status='failed' then return 'failed'; end if;
   raise exception 'Payment attempt already finalized';
 end if;
 if p_amount_paise<>v_attempt.amount_paise or upper(p_currency)<>upper(v_attempt.currency) then
   raise exception 'Failed payment amount or currency mismatch';
 end if;
 update public.payment_attempts set provider_payment_id=p_payment_id,status='failed',updated_at=now()
 where id=v_attempt.id and status='created';
 if not found then raise exception 'Payment attempt is not active'; end if;
 insert into public.booking_events(booking_id,event_type,event_note,actor_user_id)
 values(v_attempt.booking_id,'payment_failed','Razorpay reported a failed payment attempt. The booking hold remains active until expiry.',null);
 return 'failed';
end;
$$;
revoke all on function public.webhook_mark_razorpay_payment_failed(text,text,bigint,text) from public,anon,authenticated;
grant execute on function public.webhook_mark_razorpay_payment_failed(text,text,bigint,text) to service_role;
