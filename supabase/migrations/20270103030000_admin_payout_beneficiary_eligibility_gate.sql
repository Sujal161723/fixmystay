create or replace function public.admin_list_payout_beneficiary_status()
returns table(profile_id uuid,hotel_id uuid,hotel_name text,city text,verification_status text,beneficiary_status text,razorpayx_contact_id text,razorpayx_fund_account_id text,beneficiary_created_at timestamptz,last_error_code text,payout_eligible boolean,eligibility_reason text)
language plpgsql security definer set search_path=''
as $$
begin
 if auth.uid() is null or not public.is_super_admin() then raise exception 'Super Admin access required' using errcode='42501'; end if;
 return query
 select b.id,b.hotel_id,h.name,h.city,b.verification_status,b.beneficiary_status,b.razorpayx_contact_id,b.razorpayx_fund_account_id,b.beneficiary_created_at,b.beneficiary_last_error_code,
  (b.verification_status='approved' and b.beneficiary_status='created' and b.razorpayx_fund_account_id is not null),
  case when b.verification_status<>'approved' then 'Bank profile approval required'
   when b.beneficiary_status<>'created' then 'RazorpayX beneficiary not created'
   when b.razorpayx_fund_account_id is null then 'Fund account reference missing'
   else 'Eligible for payout approval' end
 from public.hotel_payout_bank_profiles b join public.hotels h on h.id=b.hotel_id order by h.name;
end $$;
revoke all on function public.admin_list_payout_beneficiary_status() from public,anon;
grant execute on function public.admin_list_payout_beneficiary_status() to authenticated;

create or replace function public.admin_approve_hotel_payout(p_payout_id uuid)
returns void language plpgsql security definer set search_path=''
as $$
declare v_user_id uuid:=auth.uid(); v_payout public.hotel_payouts%rowtype; v_item_count bigint; v_gross bigint; v_commission bigint; v_refund bigint; v_eligible boolean;
begin
 if v_user_id is null or not public.is_super_admin() then raise exception 'Super Admin access required' using errcode='42501'; end if;
 select * into v_payout from public.hotel_payouts where id=p_payout_id for update;
 if not found then raise exception 'Payout not found'; end if;
 if v_payout.status<>'draft' then raise exception 'Only draft payouts can be approved'; end if;
 select exists(select 1 from public.hotel_payout_bank_profiles b where b.hotel_id=v_payout.hotel_id and b.verification_status='approved' and b.beneficiary_status='created' and b.razorpayx_fund_account_id is not null) into v_eligible;
 if not v_eligible then raise exception 'Payout approval blocked: approved bank profile and created RazorpayX beneficiary are required'; end if;
 select count(*),coalesce(sum(gross_paise),0),coalesce(sum(commission_paise),0),coalesce(sum(refund_paise),0) into v_item_count,v_gross,v_commission,v_refund from public.hotel_payout_items where payout_id=p_payout_id;
 if v_item_count=0 then raise exception 'Payout approval blocked: booking line items are missing'; end if;
 if v_gross<>v_payout.gross_booking_paise or v_commission<>v_payout.commission_paise or v_refund<>v_payout.refund_paise then raise exception 'Payout approval blocked: booking line-item totals do not match payout totals'; end if;
 if v_payout.net_payable_paise<>(v_payout.gross_booking_paise-v_payout.commission_paise-v_payout.tds_paise-v_payout.refund_paise+v_payout.adjustment_paise) then raise exception 'Payout approval blocked: net payable formula mismatch'; end if;
 update public.hotel_payouts set status='approved',updated_at=now() where id=p_payout_id and status='draft';
 if not found then raise exception 'Payout changed during approval'; end if;
 insert into public.admin_audit_logs(actor_user_id,action,entity_type,entity_id,details) values(v_user_id,'hotel_payout_approved_after_reconciliation','hotel_payout',p_payout_id,jsonb_build_object('item_count',v_item_count,'gross_paise',v_gross,'commission_paise',v_commission,'refund_paise',v_refund,'beneficiary_required',true));
end $$;
revoke all on function public.admin_approve_hotel_payout(uuid) from public,anon;
grant execute on function public.admin_approve_hotel_payout(uuid) to authenticated;

create or replace function public.enforce_hotel_payout_beneficiary_readiness()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
 if new.status in ('approved','processing','paid') and old.status is distinct from new.status then
  if not exists(select 1 from public.hotel_payout_bank_profiles b where b.hotel_id=new.hotel_id and b.verification_status='approved' and b.beneficiary_status='created' and b.razorpayx_fund_account_id is not null) then
   raise exception 'Payout status change blocked: approved bank profile and active RazorpayX beneficiary are required';
  end if;
 end if;
 return new;
end $$;
revoke all on function public.enforce_hotel_payout_beneficiary_readiness() from public,anon,authenticated;
drop trigger if exists enforce_hotel_payout_beneficiary_readiness_trigger on public.hotel_payouts;
create trigger enforce_hotel_payout_beneficiary_readiness_trigger before update of status on public.hotel_payouts for each row execute function public.enforce_hotel_payout_beneficiary_readiness();