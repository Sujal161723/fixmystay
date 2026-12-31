create table if not exists public.razorpay_webhook_events (
  provider_event_id text primary key,
  event_type text not null,
  received_at timestamptz not null default now()
);
alter table public.razorpay_webhook_events enable row level security;
revoke all on public.razorpay_webhook_events from public, anon, authenticated;
grant select, insert, update on public.razorpay_webhook_events to service_role;

create or replace function public.webhook_mark_razorpay_payment_failed(
 p_order_id text,p_payment_id text,p_amount_paise bigint,p_currency text,p_event_id text
) returns text language plpgsql security definer set search_path=''
as $$
declare v_attempt public.payment_attempts%rowtype; v_inserted text;
begin
 if p_event_id is null or length(trim(p_event_id))<5 then raise exception 'Missing Razorpay event id'; end if;
 select * into v_attempt from public.payment_attempts where provider_order_id=p_order_id for update;
 if not found then raise exception 'Unknown Razorpay order'; end if;
 if p_amount_paise<>v_attempt.amount_paise or upper(p_currency)<>upper(v_attempt.currency) then
   raise exception 'Failed payment amount or currency mismatch';
 end if;
 insert into public.razorpay_webhook_events(provider_event_id,event_type)
 values(p_event_id,'payment.failed')
 on conflict (provider_event_id) do nothing
 returning provider_event_id into v_inserted;
 if v_inserted is null then return 'duplicate_event'; end if;
 insert into public.booking_events(booking_id,event_type,event_note,actor_user_id)
 values(v_attempt.booking_id,'payment_failed','Razorpay reported a failed payment attempt. The customer may retry while the booking hold remains active.',null);
 return 'failed_event_recorded';
end; $$;
revoke all on function public.webhook_mark_razorpay_payment_failed(text,text,bigint,text,text) from public,anon,authenticated;
grant execute on function public.webhook_mark_razorpay_payment_failed(text,text,bigint,text,text) to service_role;
