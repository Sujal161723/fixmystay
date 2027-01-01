-- Preserve failed/reversed transfer history while permitting an explicitly authorized retry.
alter table public.hotel_payout_transfer_operations
 drop constraint if exists hotel_payout_transfer_one_active;

create unique index if not exists hotel_payout_transfer_one_nonterminal_per_payout
 on public.hotel_payout_transfer_operations(payout_id)
 where status in ('initiated','pending','queued','processing','unknown');

create or replace function public.admin_prepare_hotel_payout_transfer(p_payout_id uuid)
returns table(operation_id uuid,idempotency_key text,amount_paise bigint,hotel_id uuid,fund_account_id text,reference_id text)
language plpgsql security definer set search_path=''
as $$
declare
 v_user uuid:=auth.uid();
 v_p public.hotel_payouts%rowtype;
 v_b public.hotel_payout_bank_profiles%rowtype;
 v_op public.hotel_payout_transfer_operations%rowtype;
begin
 if v_user is null or not public.is_super_admin() then raise exception 'Super Admin access required' using errcode='42501'; end if;
 select * into v_p from public.hotel_payouts where id=p_payout_id for update;
 if not found then raise exception 'Payout not found'; end if;
 if v_p.status<>'approved' then raise exception 'Only approved payouts can be prepared for transfer'; end if;
 select * into v_b from public.hotel_payout_bank_profiles where hotel_id=v_p.hotel_id for update;
 if not found or v_b.verification_status<>'approved' or v_b.beneficiary_status<>'created' or v_b.razorpayx_fund_account_id is null then raise exception 'Approved bank profile and RazorpayX beneficiary are required'; end if;
 if v_p.net_payable_paise<=0 then raise exception 'Payout amount must be positive'; end if;
 select * into v_op from public.hotel_payout_transfer_operations where payout_id=p_payout_id order by created_at desc limit 1 for update;
 if found then
  if v_op.status in ('failed','reversed') then raise exception 'Failed transfer requires the explicit retry action'; end if;
  if v_op.fund_account_id is null or v_op.reference_id is null then raise exception 'Existing transfer operation needs reconciliation before dispatch'; end if;
  return query select v_op.id,v_op.idempotency_key,v_op.amount_paise,v_op.hotel_id,v_op.fund_account_id,v_op.reference_id; return;
 end if;
 insert into public.hotel_payout_transfer_operations(payout_id,hotel_id,amount_paise,idempotency_key,created_by,fund_account_id,reference_id)
 values(v_p.id,v_p.hotel_id,v_p.net_payable_paise,gen_random_uuid()::text,v_user,v_b.razorpayx_fund_account_id,'FMS-'||replace(gen_random_uuid()::text,'-',''))
 returning * into v_op;
 insert into public.admin_audit_logs(actor_user_id,action,entity_type,entity_id,details)
 values(v_user,'hotel_payout_transfer_prepared','hotel_payout',v_p.id,jsonb_build_object('operation_id',v_op.id,'amount_paise',v_op.amount_paise,'provider','razorpayx'));
 return query select v_op.id,v_op.idempotency_key,v_op.amount_paise,v_op.hotel_id,v_op.fund_account_id,v_op.reference_id;
end;
$$;

create or replace function public.admin_retry_hotel_payout_transfer(p_payout_id uuid)
returns table(operation_id uuid,idempotency_key text,amount_paise bigint,hotel_id uuid,fund_account_id text,reference_id text)
language plpgsql security definer set search_path=''
as $$
declare
 v_user uuid:=auth.uid();
 v_p public.hotel_payouts%rowtype;
 v_b public.hotel_payout_bank_profiles%rowtype;
 v_previous public.hotel_payout_transfer_operations%rowtype;
 v_new public.hotel_payout_transfer_operations%rowtype;
begin
 if v_user is null or not public.is_super_admin() then raise exception 'Super Admin access required' using errcode='42501'; end if;
 select * into v_p from public.hotel_payouts where id=p_payout_id for update;
 if not found then raise exception 'Payout not found'; end if;
 select * into v_previous from public.hotel_payout_transfer_operations
 where payout_id=p_payout_id order by created_at desc limit 1 for update;
 -- A repeated explicit retry request reuses the already-created nonterminal operation.
 if v_p.status='approved' and found and v_previous.status in ('initiated','pending','queued','processing','unknown') then
  return query select v_previous.id,v_previous.idempotency_key,v_previous.amount_paise,v_previous.hotel_id,v_previous.fund_account_id,v_previous.reference_id;
  return;
 end if;
 if v_p.status<>'failed' then raise exception 'Only failed payouts can start a new transfer retry'; end if;
 if not found or v_previous.status not in ('failed','reversed') then
  raise exception 'Latest transfer operation is not confirmed failed or reversed';
 end if;
 if exists(select 1 from public.hotel_payout_transfer_operations where payout_id=p_payout_id and status in ('initiated','pending','queued','processing','unknown')) then
  raise exception 'An unresolved transfer operation already exists';
 end if;
 if exists(select 1 from public.hotel_payout_transfer_operations where payout_id=p_payout_id and status='processed') then
  raise exception 'A processed transfer cannot be retried';
 end if;
 select * into v_b from public.hotel_payout_bank_profiles where hotel_id=v_p.hotel_id for update;
 if not found or v_b.verification_status<>'approved' or v_b.beneficiary_status<>'created' or v_b.razorpayx_fund_account_id is null then
  raise exception 'Approved bank profile and RazorpayX beneficiary are required before retry';
 end if;
 if v_p.net_payable_paise<=0 then raise exception 'Payout amount must be positive'; end if;

 update public.hotel_payouts set status='approved',updated_at=now() where id=p_payout_id and status='failed';
 if not found then raise exception 'Payout changed during retry preparation'; end if;
 insert into public.hotel_payout_transfer_operations(
  payout_id,hotel_id,amount_paise,idempotency_key,created_by,fund_account_id,reference_id
 ) values(
  v_p.id,v_p.hotel_id,v_p.net_payable_paise,gen_random_uuid()::text,v_user,
  v_b.razorpayx_fund_account_id,'FMS-'||replace(gen_random_uuid()::text,'-','')
 ) returning * into v_new;
 insert into public.admin_audit_logs(actor_user_id,action,entity_type,entity_id,details)
 values(v_user,'hotel_payout_transfer_retry_prepared','hotel_payout',v_p.id,
  jsonb_build_object('previous_operation_id',v_previous.id,'operation_id',v_new.id,'amount_paise',v_new.amount_paise));
 return query select v_new.id,v_new.idempotency_key,v_new.amount_paise,v_new.hotel_id,v_new.fund_account_id,v_new.reference_id;
end;
$$;
revoke all on function public.admin_retry_hotel_payout_transfer(uuid) from public,anon;
grant execute on function public.admin_retry_hotel_payout_transfer(uuid) to authenticated;
