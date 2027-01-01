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
 if v_status in ('pending','queued','processing') then
  update public.hotel_payouts set status='processing',updated_at=now() where id=v_op.payout_id and status='approved';
 elsif v_status='processed' then
  update public.hotel_payouts set status='paid',utr_reference=coalesce(p_utr,utr_reference),paid_at=coalesce(paid_at,now()),paid_by=v_user,updated_at=now() where id=v_op.payout_id and status in ('approved','processing');
 elsif v_status='failed' then
  update public.hotel_payouts set status='failed',updated_at=now() where id=v_op.payout_id and status in ('approved','processing');
 end if;
 insert into public.admin_audit_logs(actor_user_id,action,entity_type,entity_id,details) values(v_user,'hotel_payout_transfer_provider_result','hotel_payout',v_op.payout_id,jsonb_build_object('operation_id',p_operation_id,'provider_status',v_status,'provider_payout_id',p_provider_payout_id,'error_code',p_error_code));
end $$;
revoke all on function public.admin_record_hotel_payout_transfer_result(uuid,text,text,text,text,text) from public,anon;
grant execute on function public.admin_record_hotel_payout_transfer_result(uuid,text,text,text,text,text) to authenticated;