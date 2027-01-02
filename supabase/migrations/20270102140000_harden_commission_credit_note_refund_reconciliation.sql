-- Serialize credit-note issuance per payout booking line and prevent over-crediting.
create or replace function public.admin_issue_partner_commission_credit_note(p_reconciliation_id uuid,p_reason text)
returns uuid language plpgsql security definer set search_path=''
as $$
declare r public.hotel_refund_payout_reconciliation%rowtype;ro public.refund_operations%rowtype;inv public.partner_commission_invoices%rowtype;item public.hotel_payout_items%rowtype;v_existing uuid;v_taxable bigint;v_taxable_used bigint;v_cgst bigint;v_sgst bigint;v_igst bigint:=0;v_tax bigint;v_total bigint;v_num text;v_used bigint;
begin
 if auth.uid() is null or not exists(select 1 from public.user_roles ur where ur.user_id=auth.uid() and ur.role in ('super_admin','finance_manager') and ur.hotel_id is null) then raise exception 'Finance access required' using errcode='42501';end if;
 if length(trim(coalesce(p_reason,'')))<8 then raise exception 'A meaningful credit note reason is required' using errcode='22023';end if;
 select * into r from public.hotel_refund_payout_reconciliation where id=p_reconciliation_id for update;
 if not found or r.payout_id is null then raise exception 'Refund must be linked to an original payout';end if;
 select * into ro from public.refund_operations where id=r.refund_operation_id;
 if not found or ro.status<>'processed' then raise exception 'Only fully processed refunds qualify; partial/manual-review refunds are excluded';end if;
 select id into v_existing from public.partner_commission_credit_notes where reconciliation_id=r.id;
 if v_existing is not null then return v_existing;end if;
 select * into inv from public.partner_commission_invoices where payout_id=r.payout_id and hotel_id=r.hotel_id;
 if not found then raise exception 'Original commission GST invoice is required before issuing a credit note';end if;
 -- Lock the shared booking payout line, not just the individual refund reconciliation.
 -- This serializes different refunds for the same booking before the cumulative check.
 select * into item from public.hotel_payout_items where payout_id=r.payout_id and booking_id=r.booking_id for update;
 if not found or item.gross_paise<=0 then raise exception 'Original payout booking line item not found';end if;
 select coalesce(sum(c.refund_amount_paise),0),coalesce(sum(c.taxable_reduction_paise),0) into v_used,v_taxable_used from public.partner_commission_credit_notes c where c.invoice_id=inv.id and c.reconciliation_id in (select id from public.hotel_refund_payout_reconciliation where booking_id=r.booking_id and payout_id=r.payout_id);
 if v_used+r.refund_amount_paise>item.gross_paise then raise exception 'Refund amount exceeds remaining booking gross amount for credit-note calculation';end if;
 -- Allocate rounding cumulatively so multiple partial refunds sum to the same
 -- taxable reduction as one equivalent full refund.
 v_taxable:=round(item.commission_paise::numeric*(v_used+r.refund_amount_paise)/item.gross_paise)::bigint-v_taxable_used;
 if inv.taxable_value_paise=0 then raise exception 'Original invoice has no taxable commission value';end if;
 v_tax:=round(v_taxable::numeric*inv.gst_rate_bps/10000)::bigint;
 if inv.igst_paise>0 then v_igst:=v_tax;else v_cgst:=v_tax/2;v_sgst:=v_tax-v_cgst;end if;
 if v_taxable+coalesce((select sum(c.taxable_reduction_paise) from public.partner_commission_credit_notes c where c.invoice_id=inv.id),0)>inv.taxable_value_paise then raise exception 'Cumulative credit-note taxable reduction exceeds the original invoice taxable value';end if;
 v_total:=v_taxable+v_tax;
 v_num:='FMS-CN-'||to_char(current_date,'YYYY')||'-'||lpad(nextval('public.partner_commission_credit_note_seq')::text,7,'0');
 insert into public.partner_commission_credit_notes(invoice_id,reconciliation_id,hotel_id,credit_note_number,reason,refund_amount_paise,taxable_reduction_paise,cgst_reduction_paise,sgst_reduction_paise,igst_reduction_paise,total_tax_reduction_paise,credit_total_paise,created_by)
 values(inv.id,r.id,r.hotel_id,v_num,trim(p_reason),r.refund_amount_paise,v_taxable,v_cgst,v_sgst,v_igst,v_tax,v_total,auth.uid()) returning id into v_existing;
 insert into public.admin_audit_logs(actor_user_id,action,entity_type,entity_id,details) values(auth.uid(),'partner_commission_gst_credit_note_issued','partner_commission_credit_note',v_existing,jsonb_build_object('invoice_id',inv.id,'reconciliation_id',r.id,'refund_amount_paise',r.refund_amount_paise,'taxable_reduction_paise',v_taxable,'credit_total_paise',v_total));
 return v_existing;
end $$;
revoke all on function public.admin_issue_partner_commission_credit_note(uuid,text) from public,anon;
grant execute on function public.admin_issue_partner_commission_credit_note(uuid,text) to authenticated;

alter table public.partner_commission_credit_notes
  drop constraint if exists partner_commission_credit_note_tax_sum_check;
alter table public.partner_commission_credit_notes
  add constraint partner_commission_credit_note_tax_sum_check
  check (total_tax_reduction_paise = cgst_reduction_paise + sgst_reduction_paise + igst_reduction_paise);
alter table public.partner_commission_credit_notes
  drop constraint if exists partner_commission_credit_note_total_check;
alter table public.partner_commission_credit_notes
  add constraint partner_commission_credit_note_total_check
  check (credit_total_paise = taxable_reduction_paise + total_tax_reduction_paise);
