alter table public.hotel_payout_transfer_operations
 add column if not exists fund_account_id text,
 add column if not exists reference_id text;
create or replace function public.admin_prepare_hotel_payout_transfer(p_payout_id uuid)
returns table(operation_id uuid,idempotency_key text,amount_paise bigint,hotel_id uuid,fund_account_id text,reference_id text)
language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_p public.hotel_payouts%rowtype; v_b public.hotel_payout_bank_profiles%rowtype; v_op public.hotel_payout_transfer_operations%rowtype;
begin
 if v_user is null or not public.is_super_admin() then raise exception 'Super Admin access required' using errcode='42501'; end if;
 select * into v_p from public.hotel_payouts where id=p_payout_id for update;
 if not found then raise exception 'Payout not found'; end if;
 if v_p.status<>'approved' then raise exception 'Only approved payouts can be prepared for transfer'; end if;
 select * into v_b from public.hotel_payout_bank_profiles where hotel_id=v_p.hotel_id for update;
 if not found or v_b.verification_status<>'approved' or v_b.beneficiary_status<>'created' or v_b.razorpayx_fund_account_id is null then raise exception 'Approved bank profile and RazorpayX beneficiary are required'; end if;
 if v_p.net_payable_paise<=0 then raise exception 'Payout amount must be positive'; end if;
 select * into v_op from public.hotel_payout_transfer_operations where payout_id=p_payout_id for update;
 if found then
  if v_op.status in ('failed','reversed') then raise exception 'Transfer failed; separately authorized retry workflow is required'; end if;
  if v_op.fund_account_id is null or v_op.reference_id is null then raise exception 'Existing transfer operation needs reconciliation before dispatch'; end if;
  return query select v_op.id,v_op.idempotency_key,v_op.amount_paise,v_op.hotel_id,v_op.fund_account_id,v_op.reference_id; return;
 end if;
 insert into public.hotel_payout_transfer_operations(payout_id,hotel_id,amount_paise,idempotency_key,created_by,fund_account_id,reference_id)
 values(v_p.id,v_p.hotel_id,v_p.net_payable_paise,gen_random_uuid()::text,v_user,v_b.razorpayx_fund_account_id,'FMS-'||replace(gen_random_uuid()::text,'-',''))
 returning * into v_op;
 insert into public.admin_audit_logs(actor_user_id,action,entity_type,entity_id,details)
 values(v_user,'hotel_payout_transfer_prepared','hotel_payout',v_p.id,jsonb_build_object('operation_id',v_op.id,'amount_paise',v_op.amount_paise,'provider','razorpayx'));
 return query select v_op.id,v_op.idempotency_key,v_op.amount_paise,v_op.hotel_id,v_op.fund_account_id,v_op.reference_id;
end $$;
revoke all on function public.admin_prepare_hotel_payout_transfer(uuid) from public,anon;
grant execute on function public.admin_prepare_hotel_payout_transfer(uuid) to authenticated;