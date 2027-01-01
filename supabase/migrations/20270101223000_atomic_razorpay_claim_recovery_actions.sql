create or replace function public.service_record_razorpay_order_claim_event(
  p_booking_id uuid,
  p_action text,
  p_provider_order_id text default null,
  p_provider_status text default null,
  p_provider_match_count integer default 0,
  p_details jsonb default '{}'::jsonb,
  p_performed_by uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare v_id uuid;
begin
  if p_action not in ('provider_order_attached','claim_released','manual_review_required') then
    raise exception 'Invalid recovery audit action';
  end if;
  insert into public.razorpay_order_claim_recovery_events(
    booking_id, action, provider_order_id, provider_status,
    provider_match_count, details, performed_by
  ) values (
    p_booking_id, p_action, p_provider_order_id, p_provider_status,
    greatest(0, p_provider_match_count), coalesce(p_details, '{}'::jsonb), p_performed_by
  ) returning id into v_id;
  return v_id;
end;
$function$;

create or replace function public.service_attach_razorpay_order_claim(
  p_booking_id uuid,
  p_customer_user_id uuid,
  p_order_id text,
  p_amount_paise bigint,
  p_currency text,
  p_claim_token uuid,
  p_provider_status text,
  p_performed_by uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  perform public.customer_attach_razorpay_order(
    p_booking_id, p_customer_user_id, p_order_id,
    p_amount_paise, p_currency, p_claim_token
  );
  insert into public.razorpay_order_claim_recovery_events(
    booking_id, action, provider_order_id, provider_status,
    provider_match_count, details, performed_by
  ) values (
    p_booking_id, 'provider_order_attached', p_order_id, p_provider_status,
    1, jsonb_build_object('payment_reconciled', false), p_performed_by
  );
end;
$function$;

create or replace function public.service_release_razorpay_order_claim(
  p_booking_id uuid,
  p_claim_token uuid,
  p_performed_by uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare v_deleted integer;
begin
  delete from public.razorpay_order_creation_claims
  where booking_id = p_booking_id and claim_token = p_claim_token;
  get diagnostics v_deleted = row_count;
  if v_deleted = 1 then
    insert into public.razorpay_order_claim_recovery_events(
      booking_id, action, provider_match_count, details, performed_by
    ) values (
      p_booking_id, 'claim_released', 0,
      jsonb_build_object('reason', 'Fresh Razorpay receipt lookup returned no matching order'),
      p_performed_by
    );
  end if;
  return v_deleted = 1;
end;
$function$;

revoke all on function public.service_record_razorpay_order_claim_event(uuid,text,text,text,integer,jsonb,uuid) from public, anon, authenticated;
revoke all on function public.service_attach_razorpay_order_claim(uuid,uuid,text,bigint,text,uuid,text,uuid) from public, anon, authenticated;
revoke all on function public.service_release_razorpay_order_claim(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.service_record_razorpay_order_claim_event(uuid,text,text,text,integer,jsonb,uuid) to service_role;
grant execute on function public.service_attach_razorpay_order_claim(uuid,uuid,text,bigint,text,uuid,text,uuid) to service_role;
grant execute on function public.service_release_razorpay_order_claim(uuid,uuid,uuid) to service_role;
