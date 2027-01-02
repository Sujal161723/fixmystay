-- A reversed RazorpayX payout means a previously deducted refund recovery
-- was not actually collected. Re-open it so Finance can carry it forward again.
create or replace function public.sync_refund_recovery_on_payout_settlement()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
begin
 if new.status='paid' and old.status is distinct from new.status then
  update public.hotel_refund_recovery_adjustments
  set status='collected',updated_at=now()
  where target_payout_id=new.id and status='attached';
 elsif old.status='paid' and new.status='failed' then
  update public.hotel_refund_recovery_adjustments
  set status='attached',updated_at=now()
  where target_payout_id=new.id and status='collected';
 end if;
 return new;
end;
$$;
revoke all on function public.sync_refund_recovery_on_payout_settlement() from public,anon,authenticated;
