create sequence if not exists public.partner_commission_credit_note_seq start 1;
create table if not exists public.partner_commission_credit_notes(
 id uuid primary key default gen_random_uuid(),invoice_id uuid not null references public.partner_commission_invoices(id) on delete restrict,
 reconciliation_id uuid not null unique references public.hotel_refund_payout_reconciliation(id) on delete restrict,
 hotel_id uuid not null references public.hotels(id) on delete restrict,credit_note_number text not null unique,
 credit_note_date date not null default current_date,reason text not null,refund_amount_paise bigint not null check(refund_amount_paise>0),
 taxable_reduction_paise bigint not null check(taxable_reduction_paise>=0),cgst_reduction_paise bigint not null default 0,
 sgst_reduction_paise bigint not null default 0,igst_reduction_paise bigint not null default 0,total_tax_reduction_paise bigint not null default 0,
 credit_total_paise bigint not null check(credit_total_paise>=0),status text not null default 'issued' check(status in ('issued','pdf_ready')),
 pdf_storage_path text,created_by uuid references auth.users(id),created_at timestamptz not null default now()
);
create index if not exists partner_commission_credit_notes_hotel_idx on public.partner_commission_credit_notes(hotel_id,credit_note_date desc);
alter table public.partner_commission_credit_notes enable row level security;
drop policy if exists partner_commission_credit_notes_partner_read on public.partner_commission_credit_notes;
create policy partner_commission_credit_notes_partner_read on public.partner_commission_credit_notes for select to authenticated using(private.is_hotel_partner(hotel_id));
drop policy if exists partner_commission_credit_notes_admin_read on public.partner_commission_credit_notes;
create policy partner_commission_credit_notes_admin_read on public.partner_commission_credit_notes for select to authenticated using(exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role in ('super_admin','finance_manager') and ur.hotel_id is null));
revoke all on public.partner_commission_credit_notes from anon,authenticated;
grant select on public.partner_commission_credit_notes to authenticated;
create or replace function public.admin_issue_partner_commission_credit_note(p_reconciliation_id uuid,p_reason text)
returns uuid language plpgsql security definer set search_path=''
as $$
declare r public.hotel_refund_payout_reconciliation%rowtype;ro public.refund_operations%rowtype;inv public.partner_commission_invoices%rowtype;item public.hotel_payout_items%rowtype;v_existing uuid;v_taxable bigint;v_cgst bigint;v_sgst bigint;v_igst bigint:=0;v_tax bigint;v_total bigint;v_num text;v_used bigint;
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
 select * into item from public.hotel_payout_items where payout_id=r.payout_id and booking_id=r.booking_id;
 if not found or item.gross_paise<=0 then raise exception 'Original payout booking line item not found';end if;
 select coalesce(sum(refund_amount_paise),0) into v_used from public.partner_commission_credit_notes where invoice_id=inv.id and reconciliation_id in (select id from public.hotel_refund_payout_reconciliation where booking_id=r.booking_id and payout_id=r.payout_id);
 if v_used+r.refund_amount_paise>item.gross_paise then raise exception 'Refund amount exceeds remaining booking gross amount for credit-note calculation';end if;
 v_taxable:=round(item.commission_paise::numeric*r.refund_amount_paise/item.gross_paise)::bigint;
 if inv.taxable_value_paise=0 then raise exception 'Original invoice has no taxable commission value';end if;
 if inv.igst_paise>0 then v_igst:=round(v_taxable::numeric*inv.gst_rate_bps/10000)::bigint;v_cgst:=0;v_sgst:=0;
 else v_cgst:=round(v_taxable::numeric*inv.gst_rate_bps/20000)::bigint;v_sgst:=round(v_taxable::numeric*inv.gst_rate_bps/20000)::bigint;end if;
 v_tax:=v_cgst+v_sgst+v_igst;v_total:=v_taxable+v_tax;
 v_num:='FMS-CN-'||to_char(current_date,'YYYY')||'-'||lpad(nextval('public.partner_commission_credit_note_seq')::text,7,'0');
 insert into public.partner_commission_credit_notes(invoice_id,reconciliation_id,hotel_id,credit_note_number,reason,refund_amount_paise,taxable_reduction_paise,cgst_reduction_paise,sgst_reduction_paise,igst_reduction_paise,total_tax_reduction_paise,credit_total_paise,created_by)
 values(inv.id,r.id,r.hotel_id,v_num,trim(p_reason),r.refund_amount_paise,v_taxable,v_cgst,v_sgst,v_igst,v_tax,v_total,auth.uid()) returning id into v_existing;
 insert into public.admin_audit_logs(actor_user_id,action,entity_type,entity_id,details) values(auth.uid(),'partner_commission_gst_credit_note_issued','partner_commission_credit_note',v_existing,jsonb_build_object('invoice_id',inv.id,'reconciliation_id',r.id,'refund_amount_paise',r.refund_amount_paise,'taxable_reduction_paise',v_taxable,'credit_total_paise',v_total));
 return v_existing;
end $$;
create or replace function public.partner_list_own_commission_credit_notes(p_invoice_id uuid)
returns table(id uuid,credit_note_number text,credit_note_date date,reason text,refund_amount_paise bigint,taxable_reduction_paise bigint,cgst_reduction_paise bigint,sgst_reduction_paise bigint,igst_reduction_paise bigint,total_tax_reduction_paise bigint,credit_total_paise bigint,pdf_storage_path text)
language sql stable security definer set search_path=''
as $$ select c.id,c.credit_note_number,c.credit_note_date,c.reason,c.refund_amount_paise,c.taxable_reduction_paise,c.cgst_reduction_paise,c.sgst_reduction_paise,c.igst_reduction_paise,c.total_tax_reduction_paise,c.credit_total_paise,c.pdf_storage_path from public.partner_commission_credit_notes c where c.invoice_id=p_invoice_id and private.is_hotel_partner(c.hotel_id) $$;
create or replace function public.admin_list_partner_commission_credit_notes()
returns table(id uuid,hotel_name text,invoice_number text,credit_note_number text,credit_note_date date,reason text,refund_amount_paise bigint,taxable_reduction_paise bigint,credit_total_paise bigint)
language plpgsql stable security definer set search_path=''
as $$ begin
 if auth.uid() is null or not exists(select 1 from public.user_roles ur where ur.user_id=auth.uid() and ur.role in ('super_admin','finance_manager') and ur.hotel_id is null) then raise exception 'Finance access required' using errcode='42501';end if;
 return query select c.id,h.name,i.invoice_number,c.credit_note_number,c.credit_note_date,c.reason,c.refund_amount_paise,c.taxable_reduction_paise,c.credit_total_paise from public.partner_commission_credit_notes c join public.hotels h on h.id=c.hotel_id join public.partner_commission_invoices i on i.id=c.invoice_id order by c.created_at desc limit 500;
end $$;
revoke all on function public.admin_issue_partner_commission_credit_note(uuid,text) from public,anon;
revoke all on function public.partner_list_own_commission_credit_notes(uuid) from public,anon;
revoke all on function public.admin_list_partner_commission_credit_notes() from public,anon;
grant execute on function public.admin_issue_partner_commission_credit_note(uuid,text) to authenticated;
grant execute on function public.partner_list_own_commission_credit_notes(uuid) to authenticated;
grant execute on function public.admin_list_partner_commission_credit_notes() to authenticated;