-- Freeze the approved settlement amount and calculation inputs before any
-- RazorpayX dispatch. Every transfer/retry must use the approved snapshot.
alter table public.hotel_payouts
 add column if not exists approved_net_payable_paise bigint;

create or replace function public.guard_approved_hotel_payout_amount()
returns trigger
language plpgsql
set search_path=''
as $$
begin
 if old.status<>'draft' and (
  new.hotel_id is distinct from old.hotel_id
  or new.period_start is distinct from old.period_start
  or new.period_end is distinct from old.period_end
  or new.gross_booking_paise is distinct from old.gross_booking_paise
  or new.commission_paise is distinct from old.commission_paise
  or new.tds_paise is distinct from old.tds_paise
  or new.refund_paise is distinct from old.refund_paise
  or new.adjustment_paise is distinct from old.adjustment_paise
  or new.net_payable_paise is distinct from old.net_payable_paise
 ) then
  raise exception 'Approved payout calculation is immutable; create a reviewed adjustment or replacement payout' using errcode='23514';
 end if;
 if old.status<>'draft' and new.approved_net_payable_paise is distinct from old.approved_net_payable_paise then
  raise exception 'Approved payout amount snapshot is immutable' using errcode='23514';
 end if;
 return new;
end;
$$;

revoke all on function public.guard_approved_hotel_payout_amount() from public,anon,authenticated;
drop trigger if exists guard_approved_hotel_payout_amount_trigger on public.hotel_payouts;
create trigger guard_approved_hotel_payout_amount_trigger
before update on public.hotel_payouts
for each row execute function public.guard_approved_hotel_payout_amount();

create or replace function public.admin_approve_hotel_payout(p_payout_id uuid)
returns void
language plpgsql
security definer
set search_path=''
as $$
declare
 v_user_id uuid:=auth.uid();
 v_payout public.hotel_payouts%rowtype;
 v_item_count bigint;
 v_gross bigint;
 v_commission bigint;
 v_refund bigint;
 v_tds bigint;
begin
 if v_user_id is null or not public.is_super_admin() then
  raise exception 'Super Admin access required' using errcode='42501';
 end if;
 select * into v_payout from public.hotel_payouts where id=p_payout_id for update;
 if not found then raise exception 'Payout not found'; end if;
 if v_payout.status<>'draft' then raise exception 'Only draft payouts can be approved'; end if;

 select count(*),coalesce(sum(gross_paise),0),coalesce(sum(commission_paise),0),
  coalesce(sum(refund_paise),0),coalesce(sum(tds_paise),0)
 into v_item_count,v_gross,v_commission,v_refund,v_tds
 from public.hotel_payout_items where payout_id=p_payout_id;

 if v_item_count=0 then raise exception 'Payout approval blocked: booking line items are missing'; end if;
 if v_gross<>v_payout.gross_booking_paise
  or v_commission<>v_payout.commission_paise
  or v_refund<>v_payout.refund_paise
  or v_tds<>v_payout.tds_paise then
  raise exception 'Payout approval blocked: booking line-item totals do not match payout totals';
 end if;
 if v_payout.net_payable_paise<>(v_payout.gross_booking_paise-v_payout.commission_paise-v_payout.tds_paise-v_payout.refund_paise+v_payout.adjustment_paise) then
  raise exception 'Payout approval blocked: net payable formula mismatch';
 end if;
 if v_payout.net_payable_paise<=0 then raise exception 'Payout approval blocked: net payable must be positive'; end if;

 update public.hotel_payouts
 set status='approved',approved_net_payable_paise=net_payable_paise,updated_at=now()
 where id=p_payout_id and status='draft';
 if not found then raise exception 'Payout changed during approval'; end if;

 insert into public.admin_audit_logs(actor_user_id,action,entity_type,entity_id,details)
 values(v_user_id,'hotel_payout_approved_after_reconciliation','hotel_payout',p_payout_id,
  jsonb_build_object(
   'item_count',v_item_count,'gross_paise',v_gross,
   'commission_paise',v_commission,'refund_paise',v_refund,
   'tds_paise',v_tds,'approved_net_payable_paise',v_payout.net_payable_paise
  ));
end;
$$;

create or replace function public.admin_prepare_hotel_payout_transfer(p_payout_id uuid)
returns table(operation_id uuid,idempotency_key text,amount_paise bigint,hotel_id uuid,fund_account_id text,reference_id text)
language plpgsql
security definer
set search_path=''
as $$
declare
 v_user uuid:=auth.uid();
 v_p public.hotel_payouts%rowtype;
 v_b public.hotel_payout_bank_profiles%rowtype;
 v_op public.hotel_payout_transfer_operations%rowtype;
begin
 if v_user is null or not public.is_super_admin() then
  raise exception 'Super Admin access required' using errcode='42501';
 end if;
 select * into v_p from public.hotel_payouts where id=p_payout_id for update;
 if not found then raise exception 'Payout not found'; end if;
 if v_p.status<>'approved' then raise exception 'Only approved payouts can be prepared for transfer'; end if;
 if v_p.approved_net_payable_paise is null or v_p.approved_net_payable_paise<=0
  or v_p.net_payable_paise<>v_p.approved_net_payable_paise then
  raise exception 'Approved payout amount snapshot is missing or does not match current settlement amount';
 end if;

 select * into v_b from public.hotel_payout_bank_profiles where hotel_id=v_p.hotel_id for update;
 if not found or v_b.verification_status<>'approved' or v_b.beneficiary_status<>'created' or v_b.razorpayx_fund_account_id is null then
  raise exception 'Approved bank profile and RazorpayX beneficiary are required';
 end if;

 select * into v_op from public.hotel_payout_transfer_operations
 where payout_id=p_payout_id order by created_at desc limit 1 for update;
 if found then
  if v_op.status in ('failed','reversed') then
   raise exception 'Failed transfer requires the explicit retry action';
  end if;
  if v_op.amount_paise<>v_p.approved_net_payable_paise then
   raise exception 'Existing transfer amount differs from approved payout snapshot; manual reconciliation required';
  end if;
  if v_op.fund_account_id is null or v_op.reference_id is null then
   raise exception 'Existing transfer operation needs reconciliation before dispatch';
  end if;
  return query select v_op.id,v_op.idempotency_key,v_op.amount_paise,v_op.hotel_id,v_op.fund_account_id,v_op.reference_id;
  return;
 end if;

 insert into public.hotel_payout_transfer_operations(
  payout_id,hotel_id,amount_paise,idempotency_key,created_by,fund_account_id,reference_id
 ) values(
  v_p.id,v_p.hotel_id,v_p.approved_net_payable_paise,gen_random_uuid()::text,v_user,
  v_b.razorpayx_fund_account_id,'FMS-'||replace(gen_random_uuid()::text,'-','')
 ) returning * into v_op;

 insert into public.admin_audit_logs(actor_user_id,action,entity_type,entity_id,details)
 values(v_user,'hotel_payout_transfer_prepared','hotel_payout',v_p.id,
  jsonb_build_object('operation_id',v_op.id,'amount_paise',v_op.amount_paise,
   'approved_net_payable_paise',v_p.approved_net_payable_paise,'provider','razorpayx'));

 return query select v_op.id,v_op.idempotency_key,v_op.amount_paise,v_op.hotel_id,v_op.fund_account_id,v_op.reference_id;
end;
$$;

revoke all on function public.admin_approve_hotel_payout(uuid) from public,anon;
grant execute on function public.admin_approve_hotel_payout(uuid) to authenticated;
revoke all on function public.admin_prepare_hotel_payout_transfer(uuid) from public,anon;
grant execute on function public.admin_prepare_hotel_payout_transfer(uuid) to authenticated;

-- Retry uses the exact approved snapshot, never a mutable recalculation.
create or replace function public.admin_retry_hotel_payout_transfer(p_payout_id uuid)
returns table(operation_id uuid,idempotency_key text,amount_paise bigint,hotel_id uuid,fund_account_id text,reference_id text)
language plpgsql
security definer
set search_path=''
as $$
declare
 v_user uuid:=auth.uid();
 v_p public.hotel_payouts%rowtype;
 v_b public.hotel_payout_bank_profiles%rowtype;
 v_previous public.hotel_payout_transfer_operations%rowtype;
 v_new public.hotel_payout_transfer_operations%rowtype;
 v_found boolean;
begin
 if v_user is null or not public.is_super_admin() then
  raise exception 'Super Admin access required' using errcode='42501';
 end if;
 select * into v_p from public.hotel_payouts where id=p_payout_id for update;
 if not found then raise exception 'Payout not found'; end if;
 select * into v_previous from public.hotel_payout_transfer_operations
 where payout_id=p_payout_id order by created_at desc limit 1 for update;
 v_found:=found;

 if v_p.status='approved' and v_found and v_previous.status in ('initiated','pending','queued','processing','unknown') then
  if v_p.approved_net_payable_paise is null or v_previous.amount_paise<>v_p.approved_net_payable_paise then
   raise exception 'Existing retry operation differs from approved payout amount snapshot';
  end if;
  return query select v_previous.id,v_previous.idempotency_key,v_previous.amount_paise,v_previous.hotel_id,v_previous.fund_account_id,v_previous.reference_id;
  return;
 end if;
 if v_p.status<>'failed' then raise exception 'Only failed payouts can start a new transfer retry'; end if;
 if not v_found or v_previous.status not in ('failed','reversed') then
  raise exception 'Latest transfer operation is not confirmed failed or reversed';
 end if;
 if v_p.approved_net_payable_paise is null or v_p.approved_net_payable_paise<=0
  or v_p.net_payable_paise<>v_p.approved_net_payable_paise
  or v_previous.amount_paise<>v_p.approved_net_payable_paise then
  raise exception 'Payout or previous transfer does not match the approved amount snapshot';
 end if;
 if exists(select 1 from public.hotel_payout_transfer_operations
  where payout_id=p_payout_id and status in ('initiated','pending','queued','processing','unknown')) then
  raise exception 'An unresolved transfer operation already exists';
 end if;
 if exists(select 1 from public.hotel_payout_transfer_operations
  where payout_id=p_payout_id and status='processed') then
  raise exception 'A processed transfer cannot be retried';
 end if;

 select * into v_b from public.hotel_payout_bank_profiles where hotel_id=v_p.hotel_id for update;
 if not found or v_b.verification_status<>'approved' or v_b.beneficiary_status<>'created' or v_b.razorpayx_fund_account_id is null then
  raise exception 'Approved bank profile and RazorpayX beneficiary are required before retry';
 end if;

 update public.hotel_payouts set status='approved',updated_at=now()
 where id=p_payout_id and status='failed';
 if not found then raise exception 'Payout changed during retry preparation'; end if;

 insert into public.hotel_payout_transfer_operations(
  payout_id,hotel_id,amount_paise,idempotency_key,created_by,fund_account_id,reference_id
 ) values(
  v_p.id,v_p.hotel_id,v_p.approved_net_payable_paise,gen_random_uuid()::text,v_user,
  v_b.razorpayx_fund_account_id,'FMS-'||replace(gen_random_uuid()::text,'-','')
 ) returning * into v_new;

 insert into public.admin_audit_logs(actor_user_id,action,entity_type,entity_id,details)
 values(v_user,'hotel_payout_transfer_retry_prepared','hotel_payout',v_p.id,
  jsonb_build_object('previous_operation_id',v_previous.id,'operation_id',v_new.id,
   'amount_paise',v_new.amount_paise,'approved_net_payable_paise',v_p.approved_net_payable_paise));

 return query select v_new.id,v_new.idempotency_key,v_new.amount_paise,v_new.hotel_id,v_new.fund_account_id,v_new.reference_id;
end;
$$;
revoke all on function public.admin_retry_hotel_payout_transfer(uuid) from public,anon;
grant execute on function public.admin_retry_hotel_payout_transfer(uuid) to authenticated;

-- A frozen payout header is not enough if its booking lines remain editable.
-- Serialize line-item writes with payout approval by locking the parent row.
create or replace function public.guard_hotel_payout_item_mutations()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
declare
 v_old_payout_id uuid;
 v_new_payout_id uuid;
begin
 if tg_op in ('UPDATE','DELETE') then
  v_old_payout_id:=old.payout_id;
  perform 1 from public.hotel_payouts
   where id=v_old_payout_id and status='draft'
   for update;
  if not found then
   raise exception 'Booking items of an approved or settled payout are immutable' using errcode='23514';
  end if;
 end if;

 if tg_op in ('INSERT','UPDATE') then
  v_new_payout_id:=new.payout_id;
  if tg_op='UPDATE' and v_new_payout_id=v_old_payout_id then
   return new;
  end if;
  perform 1 from public.hotel_payouts
   where id=v_new_payout_id and status='draft'
   for update;
  if not found then
   raise exception 'Booking items can only be added to a draft payout' using errcode='23514';
  end if;
  return new;
 end if;

 return old;
end;
$$;

revoke all on function public.guard_hotel_payout_item_mutations() from public,anon,authenticated;
drop trigger if exists guard_hotel_payout_item_mutations_trigger on public.hotel_payout_items;
create trigger guard_hotel_payout_item_mutations_trigger
before insert or update or delete on public.hotel_payout_items
for each row execute function public.guard_hotel_payout_item_mutations();
