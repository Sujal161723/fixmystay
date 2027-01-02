-- Bind each RazorpayX webhook to exactly one transfer operation and verify
-- provider-side money/beneficiary fields before mutating payout state.
create or replace function public.razorpayx_process_payout_webhook(
 p_event_id text,p_event_name text,p_payload jsonb
)
returns table(result text,operation_id uuid,provider_status text)
language plpgsql
security definer
set search_path=''
as $$
declare
 v_entity jsonb:=coalesce(p_payload #> '{payload,payout,entity}','{}'::jsonb);
 v_provider_id text:=nullif(v_entity->>'id','');
 v_reference_id text:=nullif(v_entity->>'reference_id','');
 v_status text;
 v_op_status text;
 v_utr text:=nullif(v_entity->>'utr','');
 v_amount bigint;
 v_currency text:=upper(coalesce(nullif(v_entity->>'currency',''),''));
 v_fund_account_id text:=nullif(v_entity->>'fund_account_id','');
 v_op public.hotel_payout_transfer_operations%rowtype;
 v_inserted text;
 v_existing_status text;
 v_details jsonb:=coalesce(v_entity->'status_details','{}'::jsonb);
 v_err text:=left(coalesce(v_details->>'description',v_details->>'reason',''),500);
begin
 if coalesce(current_setting('request.jwt.claim.role',true),'')<>'service_role' and auth.role()<>'service_role' then
  raise exception 'Service role required' using errcode='42501';
 end if;
 if p_event_id is null or length(p_event_id)<1 or length(p_event_id)>200 then
  raise exception 'Invalid Razorpay event ID';
 end if;

 if p_event_name not in ('payout.pending','payout.queued','payout.initiated','payout.processed','payout.failed','payout.reversed','payout.rejected','payout.cancelled','payout.updated') then
  insert into public.razorpayx_payout_webhook_events(event_id,event_name,provider_payout_id,processing_status,payload,processed_at)
  values(p_event_id,coalesce(p_event_name,'unknown'),v_provider_id,'processed',p_payload,now())
  on conflict(event_id) do nothing;
  return query select 'ignored'::text,null::uuid,null::text;
  return;
 end if;

 insert into public.razorpayx_payout_webhook_events(event_id,event_name,provider_payout_id,payload)
 values(p_event_id,p_event_name,v_provider_id,p_payload)
 on conflict(event_id) do nothing returning event_id into v_inserted;
 if v_inserted is null then
  select processing_status into v_existing_status
  from public.razorpayx_payout_webhook_events where event_id=p_event_id for update;
  if v_existing_status not in ('unmatched','rejected','received') then
   return query select 'duplicate'::text,null::uuid,null::text;
   return;
  end if;
  update public.razorpayx_payout_webhook_events
  set processing_status='received',error_message=null,processed_at=null,payload=p_payload
  where event_id=p_event_id;
 end if;

 v_status:=case p_event_name
  when 'payout.pending' then 'pending'
  when 'payout.queued' then 'queued'
  when 'payout.initiated' then 'processing'
  when 'payout.processed' then 'processed'
  when 'payout.failed' then 'failed'
  when 'payout.reversed' then 'reversed'
  when 'payout.rejected' then 'rejected'
  when 'payout.cancelled' then 'cancelled'
  else coalesce(v_entity->>'status','unknown')
 end;
 if v_status not in ('pending','queued','processing','processed','failed','reversed','rejected','cancelled') then
  update public.razorpayx_payout_webhook_events
  set processing_status='rejected',error_message='Unsupported payout status: '||coalesce(v_status,'null'),processed_at=now()
  where event_id=p_event_id;
  return query select 'unsupported_status'::text,null::uuid,v_status;
  return;
 end if;

 if v_reference_id is null and v_provider_id is null then
  update public.razorpayx_payout_webhook_events
  set processing_status='unmatched',error_message='Webhook missing reference_id and provider payout ID',processed_at=now()
  where event_id=p_event_id;
  return query select 'unmatched'::text,null::uuid,v_status;
  return;
 end if;

 -- Prefer the immutable merchant reference. Provider ID is used only when
 -- the reference is absent; if both exist, both must identify the same row.
 if v_reference_id is not null then
  select * into v_op from public.hotel_payout_transfer_operations
  where reference_id=v_reference_id
  order by created_at desc limit 1 for update;
 else
  select * into v_op from public.hotel_payout_transfer_operations
  where provider_payout_id=v_provider_id
  order by created_at desc limit 1 for update;
 end if;
 if not found then
  update public.razorpayx_payout_webhook_events
  set processing_status='unmatched',error_message='No matching payout operation for merchant reference/provider ID',processed_at=now()
  where event_id=p_event_id;
  return query select 'unmatched'::text,null::uuid,v_status;
  return;
 end if;

 if v_provider_id is not null and v_op.provider_payout_id is not null
    and v_op.provider_payout_id<>v_provider_id then
  update public.razorpayx_payout_webhook_events
  set processing_status='rejected',operation_id=v_op.id,error_message='Provider payout ID mismatch',processed_at=now()
  where event_id=p_event_id;
  return query select 'provider_id_mismatch'::text,v_op.id,v_status;
  return;
 end if;
 if v_reference_id is not null and v_op.reference_id<>v_reference_id then
  update public.razorpayx_payout_webhook_events
  set processing_status='rejected',operation_id=v_op.id,error_message='Merchant reference mismatch',processed_at=now()
  where event_id=p_event_id;
  return query select 'reference_id_mismatch'::text,v_op.id,v_status;
  return;
 end if;

 -- A provider status event is not authorization to settle a different amount,
 -- currency, or beneficiary than the operation snapshot.
 begin
  v_amount:=nullif(v_entity->>'amount','')::bigint;
 exception when others then
  v_amount:=null;
 end;
 if v_amount is null or v_amount<>v_op.amount_paise then
  update public.razorpayx_payout_webhook_events
  set processing_status='rejected',operation_id=v_op.id,
   error_message='Provider amount missing or does not match transfer snapshot',processed_at=now()
  where event_id=p_event_id;
  return query select 'amount_mismatch'::text,v_op.id,v_status;
  return;
 end if;
 if v_currency<>'INR' or v_currency<>upper(v_op.currency) then
  update public.razorpayx_payout_webhook_events
  set processing_status='rejected',operation_id=v_op.id,
   error_message='Provider currency does not match transfer currency',processed_at=now()
  where event_id=p_event_id;
  return query select 'currency_mismatch'::text,v_op.id,v_status;
  return;
 end if;
 if v_fund_account_id is null or v_op.fund_account_id is null
    or v_fund_account_id<>v_op.fund_account_id then
  update public.razorpayx_payout_webhook_events
  set processing_status='rejected',operation_id=v_op.id,
   error_message='Provider fund account is missing or does not match transfer snapshot',processed_at=now()
  where event_id=p_event_id;
  return query select 'fund_account_mismatch'::text,v_op.id,v_status;
  return;
 end if;

 v_op_status:=case when v_status in ('rejected','cancelled') then 'failed' else v_status end;
 if v_op.status='reversed'
    or (v_op.status='failed' and v_op_status<>'reversed')
    or (v_op.status='processed' and v_op_status<>'reversed')
    or (v_op.status='queued' and v_op_status='pending')
    or (v_op.status='processing' and v_op_status in ('pending','queued')) then
  update public.razorpayx_payout_webhook_events
  set processing_status='processed',operation_id=v_op.id,processed_at=now()
  where event_id=p_event_id;
  return query select 'stale_ignored'::text,v_op.id,v_op.status;
  return;
 end if;

 if v_op_status='reversed' then
  update public.hotel_payout_transfer_operations
  set provider_payout_id=coalesce(v_provider_id,provider_payout_id),
   provider_status=v_status,status='reversed',
   error_code=coalesce(v_details->>'code',v_details->>'reason'),
   error_message=nullif(v_err,''),updated_at=now()
  where id=v_op.id;
  update public.hotel_payouts
  set status='failed',
   notes=left(concat_ws(' | ',notes,'RazorpayX payout reversed: '||coalesce(v_err,'Provider reversal')),1000),
   updated_at=now()
  where id=v_op.payout_id and status in ('paid','processing','approved');
  update public.razorpayx_payout_webhook_events
  set processing_status='processed',operation_id=v_op.id,processed_at=now()
  where event_id=p_event_id;
  return query select 'processed'::text,v_op.id,v_status;
  return;
 end if;

 if v_op.status='processed' and v_op_status='processed' then
  update public.hotel_payout_transfer_operations
  set provider_payout_id=coalesce(v_provider_id,provider_payout_id),
   utr=coalesce(v_utr,utr),updated_at=now()
  where id=v_op.id;
  if v_utr is not null then
   update public.hotel_payouts
   set status='paid',utr_reference=v_utr,paid_at=coalesce(paid_at,now()),
    paid_by=v_op.created_by,updated_at=now()
   where id=v_op.payout_id and status in ('approved','processing','paid');
  end if;
  update public.razorpayx_payout_webhook_events
  set processing_status='processed',operation_id=v_op.id,processed_at=now()
  where event_id=p_event_id;
  return query select 'processed'::text,v_op.id,v_status;
  return;
 end if;

 update public.hotel_payout_transfer_operations
 set provider_payout_id=coalesce(v_provider_id,provider_payout_id),
  provider_status=v_status,status=v_op_status,utr=coalesce(v_utr,utr),
  error_code=case when v_op_status in ('failed','reversed') then coalesce(v_details->>'code',v_details->>'reason') else null end,
  error_message=case when v_op_status in ('failed','reversed') then nullif(v_err,'') else null end,
  processed_at=case when v_op_status='processed' then coalesce(processed_at,now()) else processed_at end,
  updated_at=now()
 where id=v_op.id;

 if v_op_status='processed' then
  if v_utr is not null then
   update public.hotel_payouts set status='paid',utr_reference=v_utr,
    paid_at=coalesce(paid_at,now()),paid_by=v_op.created_by,updated_at=now()
   where id=v_op.payout_id and status in ('approved','processing','paid');
  else
   update public.hotel_payouts set status='processing',updated_at=now()
   where id=v_op.payout_id and status='approved';
  end if;
 elsif v_op_status='failed' then
  update public.hotel_payouts set status='failed',
   notes=left(concat_ws(' | ',notes,'RazorpayX: '||coalesce(v_err,v_status)),1000),
   updated_at=now()
  where id=v_op.payout_id and status in ('approved','processing');
 else
  update public.hotel_payouts set status='processing',updated_at=now()
  where id=v_op.payout_id and status='approved';
 end if;

 update public.razorpayx_payout_webhook_events
 set processing_status='processed',operation_id=v_op.id,processed_at=now()
 where event_id=p_event_id;
 return query select 'processed'::text,v_op.id,v_status;
end;
$$;

revoke all on function public.razorpayx_process_payout_webhook(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.razorpayx_process_payout_webhook(text,text,jsonb) to service_role;
