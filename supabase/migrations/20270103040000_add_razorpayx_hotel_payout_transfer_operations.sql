create table if not exists public.hotel_payout_transfer_operations (
 id uuid primary key default gen_random_uuid(), payout_id uuid not null references public.hotel_payouts(id) on delete restrict,
 hotel_id uuid not null references public.hotels(id) on delete restrict, amount_paise bigint not null check(amount_paise>0),
 currency text not null default 'INR' check(currency='INR'), provider text not null default 'razorpayx' check(provider='razorpayx'),
 idempotency_key text not null unique, provider_payout_id text unique, provider_status text,
 status text not null default 'initiated' check(status in ('initiated','pending','queued','processing','processed','failed','reversed','unknown')),
 error_code text,error_message text,request_attempts integer not null default 0 check(request_attempts>=0),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),processed_at timestamptz,utr text,
 constraint hotel_payout_transfer_one_active unique(payout_id)
);
create index if not exists hotel_payout_transfer_status_idx on public.hotel_payout_transfer_operations(status,created_at desc);
alter table public.hotel_payout_transfer_operations enable row level security;
revoke all on public.hotel_payout_transfer_operations from anon,authenticated;
grant select,insert,update on public.hotel_payout_transfer_operations to service_role;
create or replace function public.admin_prepare_hotel_payout_transfer(p_payout_id uuid)
returns table(operation_id uuid,idempotency_key text,amount_paise bigint,hotel_id uuid,fund_account_id text,reference_id text)
language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_p public.hotel_payouts%rowtype; v_b public.hotel_payout_bank_profiles%rowtype; v_op public.hotel_payout_transfer_operations%rowtype;
begin
 if v_user is null or not public.is_super_admin() then raise exception 'Super Admin access required' using errcode='42501'; end if;
 select * into v_p from public.hotel_payouts where id=p_payout_id for update;
 if not found then raise exception 'Payout not found'; end if;
 if v_p.status not in ('approved','processing') then raise exception 'Payout must be approved before transfer'; end if;
 select * into v_b from public.hotel_payout_bank_profiles where hotel_id=v_p.hotel_id for update;
 if not found or v_b.verification_status<>'approved' or v_b.beneficiary_status<>'created' or v_b.razorpayx_fund_account_id is null then raise exception 'Approved bank profile and RazorpayX beneficiary are required'; end if;
 if v_p.net_payable_paise<=0 then raise exception 'Payout amount must be positive'; end if;
 select * into v_op from public.hotel_payout_transfer_operations where payout_id=p_payout_id for update;
 if found then
  if v_op.status in ('failed','reversed') then raise exception 'Transfer failed; a separately authorized retry workflow is required'; end if;
  return query select v_op.id,v_op.idempotency_key,v_op.amount_paise,v_op.hotel_id,v_b.razorpayx_fund_account_id,('FMS-'||replace(v_op.id::text,'-','')); return;
 end if;
 insert into public.hotel_payout_transfer_operations(payout_id,hotel_id,amount_paise,idempotency_key,created_by)
 values(v_p.id,v_p.hotel_id,v_p.net_payable_paise,gen_random_uuid()::text,v_user) returning * into v_op;
 update public.hotel_payouts set status='processing',updated_at=now() where id=v_p.id;
 insert into public.admin_audit_logs(actor_user_id,action,entity_type,entity_id,details)
 values(v_user,'hotel_payout_transfer_prepared','hotel_payout',v_p.id,jsonb_build_object('operation_id',v_op.id,'amount_paise',v_op.amount_paise,'provider','razorpayx'));
 return query select v_op.id,v_op.idempotency_key,v_op.amount_paise,v_op.hotel_id,v_b.razorpayx_fund_account_id,('FMS-'||replace(v_op.id::text,'-',''));
end $$;
revoke all on function public.admin_prepare_hotel_payout_transfer(uuid) from public,anon;
grant execute on function public.admin_prepare_hotel_payout_transfer(uuid) to authenticated;
create or replace function public.admin_record_hotel_payout_transfer_result(p_operation_id uuid,p_provider_payout_id text,p_provider_status text,p_error_code text default null,p_error_message text default null,p_utr text default null)
returns void language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_op public.hotel_payout_transfer_operations%rowtype; v_status text;
begin
 if v_user is null or not public.is_super_admin() then raise exception 'Super Admin access required' using errcode='42501'; end if;
 select * into v_op from public.hotel_payout_transfer_operations where id=p_operation_id for update;
 if not found then raise exception 'Transfer operation not found'; end if;
 if p_provider_status not in ('pending','queued','processing','processed','failed','reversed','unknown') then raise exception 'Invalid provider status'; end if;
 v_status:=p_provider_status;
 update public.hotel_payout_transfer_operations set provider_payout_id=coalesce(p_provider_payout_id,provider_payout_id),provider_status=p_provider_status,status=v_status,error_code=p_error_code,error_message=left(p_error_message,500),utr=coalesce(p_utr,utr),request_attempts=request_attempts+1,processed_at=case when v_status='processed' then now() else processed_at end,updated_at=now() where id=p_operation_id;
 if v_status='processed' then update public.hotel_payouts set status='paid',utr_reference=coalesce(p_utr,utr_reference),paid_at=coalesce(paid_at,now()),paid_by=v_user,updated_at=now() where id=v_op.payout_id and status='processing';
 elsif v_status='failed' then update public.hotel_payouts set status='failed',updated_at=now() where id=v_op.payout_id and status='processing'; end if;
 insert into public.admin_audit_logs(actor_user_id,action,entity_type,entity_id,details) values(v_user,'hotel_payout_transfer_provider_result','hotel_payout',v_op.payout_id,jsonb_build_object('operation_id',p_operation_id,'provider_status',v_status,'provider_payout_id',p_provider_payout_id,'error_code',p_error_code));
end $$;
revoke all on function public.admin_record_hotel_payout_transfer_result(uuid,text,text,text,text,text) from public,anon;
grant execute on function public.admin_record_hotel_payout_transfer_result(uuid,text,text,text,text,text) to authenticated;
create or replace function public.admin_list_hotel_payout_transfer_operations()
returns table(operation_id uuid,payout_id uuid,hotel_id uuid,amount_paise bigint,status text,provider_status text,provider_payout_id text,error_code text,error_message text,utr text,created_at timestamptz,updated_at timestamptz)
language plpgsql security definer set search_path=''
as $$
begin
 if auth.uid() is null or not public.is_super_admin() then raise exception 'Super Admin access required' using errcode='42501'; end if;
 return query select o.id,o.payout_id,o.hotel_id,o.amount_paise,o.status,o.provider_status,o.provider_payout_id,o.error_code,o.error_message,o.utr,o.created_at,o.updated_at from public.hotel_payout_transfer_operations o order by o.created_at desc limit 200;
end $$;
revoke all on function public.admin_list_hotel_payout_transfer_operations() from public,anon;
grant execute on function public.admin_list_hotel_payout_transfer_operations() to authenticated;