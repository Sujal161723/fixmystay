-- Reassign an uncollected refund recovery after a failed/reversed payout.
-- The old payout is immutable after approval; it is already failed and must
-- retain its historical calculation. Only the new draft receives the carry-forward deduction.
create or replace function public.admin_reassign_failed_refund_recovery(
 p_adjustment_id uuid,p_new_target_payout_id uuid
)
returns uuid
language plpgsql
security definer
set search_path=''
as $$
declare
 v_user_id uuid:=auth.uid();
 v_adjustment public.hotel_refund_recovery_adjustments%rowtype;
 v_old public.hotel_payouts%rowtype;
 v_new public.hotel_payouts%rowtype;
begin
 if v_user_id is null or not exists(
  select 1 from public.user_roles ur
  where ur.user_id=v_user_id and ur.role='super_admin' and ur.hotel_id is null
 ) then
  raise exception 'Super Admin access required' using errcode='42501';
 end if;

 select * into v_adjustment
 from public.hotel_refund_recovery_adjustments
 where id=p_adjustment_id for update;
 if not found or v_adjustment.status<>'attached' then
  raise exception 'Only an attached, uncollected recovery can be reassigned';
 end if;

 select * into v_old from public.hotel_payouts
 where id=v_adjustment.target_payout_id for update;
 if not found or v_old.status<>'failed' then
  raise exception 'The previous target payout must be failed before reassignment';
 end if;

 select * into v_new from public.hotel_payouts
 where id=p_new_target_payout_id for update;
 if not found or v_new.hotel_id<>v_adjustment.hotel_id then
  raise exception 'New payout must belong to the same hotel';
 end if;
 if v_new.status<>'draft' or v_new.period_start<=v_old.period_end then
  raise exception 'New target must be a future draft after the failed payout period';
 end if;
 if v_new.net_payable_paise-v_adjustment.refund_amount_paise<=0 then
  raise exception 'New payout cannot absorb the refund recovery without becoming non-positive';
 end if;

 -- Do not edit the failed payout: its approved snapshot and historical
 -- calculation remain intact. The recovery was never collected from it.
 update public.hotel_payouts
 set adjustment_paise=adjustment_paise-v_adjustment.refund_amount_paise,
  notes=left(coalesce(notes,'')||E'\n'||
   'Refund recovery transferred from failed payout '||v_old.id::text||'.',2000),
  updated_at=now()
 where id=v_new.id and status='draft';
 if not found then raise exception 'New target payout changed during reassignment'; end if;

 update public.hotel_refund_recovery_adjustments
 set target_payout_id=v_new.id,status='attached',updated_at=now()
 where id=v_adjustment.id and status='attached';
 if not found then raise exception 'Refund recovery changed during reassignment'; end if;

 insert into public.admin_audit_logs(actor_user_id,action,entity_type,entity_id,details)
 values(v_user_id,'refund_recovery_reassigned_after_failed_payout','hotel_payout',v_new.id,
  jsonb_build_object(
   'adjustment_id',v_adjustment.id,
   'old_target_payout_id',v_old.id,
   'new_target_payout_id',v_new.id,
   'refund_amount_paise',v_adjustment.refund_amount_paise,
   'old_failed_payout_unchanged',true
  ));
 return v_adjustment.id;
end;
$$;

revoke all on function public.admin_reassign_failed_refund_recovery(uuid,uuid) from public,anon;
grant execute on function public.admin_reassign_failed_refund_recovery(uuid,uuid) to authenticated;
