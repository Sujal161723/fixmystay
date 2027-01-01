-- Keep provider transfer reconciliation authoritative: processed without UTR is not a completed payout.
create or replace function public.admin_record_hotel_payout_transfer_result(
 p_operation_id uuid,
 p_provider_payout_id text,
 p_provider_status text,
 p_error_code text default null,
 p_error_message text default null,
 p_utr text default null
)
returns void
language plpgsql
security definer
set search_path=''
as $$
declare
 v_user uuid:=auth.uid();
 v_op public.hotel_payout_transfer_operations%rowtype;
 v_status text:=p_provider_status;
 v_final_utr text:=nullif(trim(coalesce(p_utr,'')),'');
begin
 if v_user is null or not public.is_super_admin() then
  raise exception 'Super Admin access required' using errcode='42501';
 end if;
 if v_status not in ('pending','queued','processing','processed','failed','reversed','unknown') then
  raise exception 'Invalid provider status' using errcode='22023';
 end if;
 select * into v_op
 from public.hotel_payout_transfer_operations
 where id=p_operation_id
 for update;
 if not found then raise exception 'Transfer operation not found'; end if;

 if v_op.provider_payout_id is not null
    and p_provider_payout_id is not null
    and v_op.provider_payout_id<>p_provider_payout_id then
  raise exception 'Provider payout ID mismatch' using errcode='22023';
 end if;

 -- Never let a delayed response downgrade a terminal provider state.
 if v_op.status='reversed' and v_status<>'reversed' then return; end if;
 if v_op.status='failed' and v_status not in ('failed','reversed') then return; end if;
 if v_op.status='processed' and v_status not in ('processed','reversed') then return; end if;

 update public.hotel_payout_transfer_operations
 set provider_payout_id=coalesce(p_provider_payout_id,provider_payout_id),
     provider_status=v_status,
     status=v_status,
     error_code=case when v_status in ('failed','reversed') then p_error_code else null end,
     error_message=case when v_status in ('failed','reversed') then left(p_error_message,500) else null end,
     utr=coalesce(v_final_utr,utr),
     request_attempts=request_attempts+1,
     processed_at=case when v_status='processed' then coalesce(processed_at,now()) else processed_at end,
     updated_at=now()
 where id=p_operation_id;

 if v_status='processed' then
  -- Provider's processed state without a UTR is not sufficient to mark settlement paid.
  if coalesce(v_final_utr,v_op.utr) is not null then
   update public.hotel_payouts
   set status='paid',
       utr_reference=coalesce(v_final_utr,utr_reference,v_op.utr),
       paid_at=coalesce(paid_at,now()),
       paid_by=v_op.created_by,
       updated_at=now()
   where id=v_op.payout_id and status in ('approved','processing','paid');
  else
   update public.hotel_payouts
   set status='processing',updated_at=now()
   where id=v_op.payout_id and status='approved';
  end if;
 elsif v_status in ('pending','queued','processing','unknown') then
  update public.hotel_payouts set status='processing',updated_at=now()
  where id=v_op.payout_id and status='approved';
 elsif v_status in ('failed','reversed') then
  update public.hotel_payouts
  set status='failed',
      notes=left(concat_ws(E'\n',notes,'RazorpayX: '||coalesce(nullif(p_error_message,''),v_status)),1000),
      updated_at=now()
  where id=v_op.payout_id and status in ('approved','processing','paid');
 end if;

 insert into public.admin_audit_logs(actor_user_id,action,entity_type,entity_id,details)
 values(v_user,'hotel_payout_transfer_provider_result','hotel_payout',v_op.payout_id,
  jsonb_build_object(
   'operation_id',p_operation_id,
   'provider_status',v_status,
   'provider_payout_id',coalesce(p_provider_payout_id,v_op.provider_payout_id),
   'utr_received',coalesce(v_final_utr,v_op.utr) is not null,
   'error_code',p_error_code
  ));
end;
$$;

revoke all on function public.admin_record_hotel_payout_transfer_result(uuid,text,text,text,text,text) from public,anon;
grant execute on function public.admin_record_hotel_payout_transfer_result(uuid,text,text,text,text,text) to authenticated;

-- Beneficiary approval is required before approving a draft payout.
-- Do not block settlement reconciliation after the provider has already accepted a transfer.
create or replace function public.enforce_hotel_payout_beneficiary_readiness()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
begin
 if old.status='draft' and new.status='approved' then
  if not exists(
   select 1 from public.hotel_payout_bank_profiles b
   where b.hotel_id=new.hotel_id
     and b.verification_status='approved'
     and b.beneficiary_status='created'
     and b.razorpayx_fund_account_id is not null
  ) then
   raise exception 'Payout approval blocked: approved bank profile and active RazorpayX beneficiary are required';
  end if;
 end if;
 return new;
end;
$$;

revoke all on function public.enforce_hotel_payout_beneficiary_readiness() from public,anon,authenticated;
drop trigger if exists enforce_hotel_payout_beneficiary_readiness_trigger on public.hotel_payouts;
create trigger enforce_hotel_payout_beneficiary_readiness_trigger
before update of status on public.hotel_payouts
for each row execute function public.enforce_hotel_payout_beneficiary_readiness();
