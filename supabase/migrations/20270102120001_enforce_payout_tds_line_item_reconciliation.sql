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
 v_eligible boolean;
begin
 if v_user_id is null or not public.is_super_admin() then
  raise exception 'Super Admin access required' using errcode='42501';
 end if;
 select * into v_payout from public.hotel_payouts where id=p_payout_id for update;
 if not found then raise exception 'Payout not found'; end if;
 if v_payout.status<>'draft' then raise exception 'Only draft payouts can be approved'; end if;
 select exists(select 1 from public.hotel_payout_bank_profiles b
  where b.hotel_id=v_payout.hotel_id and b.verification_status='approved'
   and b.beneficiary_status='created' and b.razorpayx_fund_account_id is not null)
 into v_eligible;
 if not v_eligible then
  raise exception 'Payout approval blocked: approved bank profile and created RazorpayX beneficiary are required';
 end if;
 select count(*),coalesce(sum(gross_paise),0),coalesce(sum(commission_paise),0),
        coalesce(sum(refund_paise),0),coalesce(sum(tds_paise),0)
 into v_item_count,v_gross,v_commission,v_refund,v_tds
 from public.hotel_payout_items where payout_id=p_payout_id;
 if v_item_count=0 then raise exception 'Payout approval blocked: booking line items are missing'; end if;
 if v_gross<>v_payout.gross_booking_paise
  or v_commission<>v_payout.commission_paise
  or v_refund<>v_payout.refund_paise
  or v_tds<>v_payout.tds_paise then
  raise exception 'Payout approval blocked: booking line-item totals (gross, commission, TDS, refund) do not match payout totals';
 end if;
 if v_payout.net_payable_paise<>(v_payout.gross_booking_paise-v_payout.commission_paise-v_payout.tds_paise-v_payout.refund_paise+v_payout.adjustment_paise) then
  raise exception 'Payout approval blocked: net payable formula mismatch';
 end if;
 update public.hotel_payouts set status='approved',updated_at=now()
 where id=p_payout_id and status='draft';
 if not found then raise exception 'Payout changed during approval'; end if;
 insert into public.admin_audit_logs(actor_user_id,action,entity_type,entity_id,details)
 values(v_user_id,'hotel_payout_approved_after_reconciliation','hotel_payout',p_payout_id,
 jsonb_build_object('item_count',v_item_count,'gross_paise',v_gross,
 'commission_paise',v_commission,'tds_paise',v_tds,'refund_paise',v_refund,
 'beneficiary_required',true));
end;
$$;

create or replace function public.admin_list_hotel_payout_audit()
returns table(
 payout_id uuid,hotel_id uuid,item_count bigint,item_gross_paise bigint,
 payout_gross_paise bigint,item_commission_paise bigint,payout_commission_paise bigint,
 item_refund_paise bigint,payout_refund_paise bigint,item_tds_paise bigint,
 payout_tds_paise bigint,expected_net_paise bigint,actual_net_paise bigint,issues text[]
)
language plpgsql
security definer
set search_path=''
as $$
begin
 if auth.uid() is null or not exists (
  select 1 from public.user_roles ur
  where ur.user_id=auth.uid() and ur.hotel_id is null
   and ur.role in ('super_admin','finance_manager')
 ) then
  raise exception 'Finance access required' using errcode='42501';
 end if;

 return query
 select p.id,p.hotel_id,
  coalesce(i.item_count,0)::bigint,
  coalesce(i.gross_paise,0)::bigint,p.gross_booking_paise,
  coalesce(i.commission_paise,0)::bigint,p.commission_paise,
  coalesce(i.refund_paise,0)::bigint,p.refund_paise,
  coalesce(i.tds_paise,0)::bigint,p.tds_paise,
  p.gross_booking_paise-p.commission_paise-p.tds_paise-p.refund_paise+p.adjustment_paise,
  p.net_payable_paise,
  array_remove(array[
   case when coalesce(i.item_count,0)=0 then 'missing_booking_items' end,
   case when coalesce(i.gross_paise,0)<>p.gross_booking_paise then 'gross_total_mismatch' end,
   case when coalesce(i.commission_paise,0)<>p.commission_paise then 'commission_total_mismatch' end,
   case when coalesce(i.refund_paise,0)<>p.refund_paise then 'refund_total_mismatch' end,
   case when coalesce(i.tds_paise,0)<>p.tds_paise then 'tds_total_mismatch' end,
   case when p.net_payable_paise<>(p.gross_booking_paise-p.commission_paise-p.tds_paise-p.refund_paise+p.adjustment_paise) then 'net_payable_formula_mismatch' end
  ],null)::text[]
 from public.hotel_payouts p
 left join lateral (
  select count(*) item_count,
   coalesce(sum(x.gross_paise),0)::bigint gross_paise,
   coalesce(sum(x.commission_paise),0)::bigint commission_paise,
   coalesce(sum(x.refund_paise),0)::bigint refund_paise,
   coalesce(sum(x.tds_paise),0)::bigint tds_paise
  from public.hotel_payout_items x where x.payout_id=p.id
 ) i on true
 order by p.created_at desc;
end;
$$;
