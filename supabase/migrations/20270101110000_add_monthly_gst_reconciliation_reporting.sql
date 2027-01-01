create or replace function public.admin_get_gst_reconciliation_monthly(p_from date default (date_trunc('year',current_date)::date),p_to date default current_date)
returns table(report_month date,invoice_count bigint,invoice_taxable_paise bigint,invoice_cgst_paise bigint,invoice_sgst_paise bigint,invoice_igst_paise bigint,invoice_tax_paise bigint,invoice_total_paise bigint,credit_note_count bigint,credit_taxable_reduction_paise bigint,credit_tax_reduction_paise bigint,credit_total_paise bigint,net_taxable_paise bigint,net_tax_paise bigint,net_invoice_value_paise bigint)
language plpgsql stable security definer set search_path=''
as $$
begin
 if auth.uid() is null or not exists(select 1 from public.user_roles ur where ur.user_id=auth.uid() and ur.role in ('super_admin','finance_manager') and ur.hotel_id is null) then raise exception 'Finance access required' using errcode='42501';end if;
 if p_from is null or p_to is null or p_from>p_to or p_to-p_from>1095 then raise exception 'Invalid reporting period (maximum three years)' using errcode='22023';end if;
 return query
 with months as (select generate_series(date_trunc('month',p_from)::date,date_trunc('month',p_to)::date,interval '1 month')::date m),
 inv as (select date_trunc('month',i.invoice_date)::date m,count(*)::bigint cnt,coalesce(sum(i.taxable_value_paise),0)::bigint taxable,coalesce(sum(i.cgst_paise),0)::bigint cgst,coalesce(sum(i.sgst_paise),0)::bigint sgst,coalesce(sum(i.igst_paise),0)::bigint igst,coalesce(sum(i.total_tax_paise),0)::bigint tax,coalesce(sum(i.invoice_total_paise),0)::bigint total from public.partner_commission_invoices i where i.invoice_date between p_from and p_to group by 1),
 cn as (select date_trunc('month',c.credit_note_date)::date m,count(*)::bigint cnt,coalesce(sum(c.taxable_reduction_paise),0)::bigint taxable,coalesce(sum(c.total_tax_reduction_paise),0)::bigint tax,coalesce(sum(c.credit_total_paise),0)::bigint total from public.partner_commission_credit_notes c where c.credit_note_date between p_from and p_to group by 1)
 select m.m,coalesce(i.cnt,0),coalesce(i.taxable,0),coalesce(i.cgst,0),coalesce(i.sgst,0),coalesce(i.igst,0),coalesce(i.tax,0),coalesce(i.total,0),coalesce(c.cnt,0),coalesce(c.taxable,0),coalesce(c.tax,0),coalesce(c.total,0),coalesce(i.taxable,0)-coalesce(c.taxable,0),coalesce(i.tax,0)-coalesce(c.tax,0),coalesce(i.total,0)-coalesce(c.total,0)
 from months m left join inv i on i.m=m.m left join cn c on c.m=m.m order by m.m desc;
end $$;
create or replace function public.admin_list_gst_invoice_gaps()
returns table(payout_id uuid,hotel_name text,period_start date,period_end date,payout_status text,commission_paise bigint,paid_at timestamptz)
language plpgsql stable security definer set search_path=''
as $$ begin
 if auth.uid() is null or not exists(select 1 from public.user_roles ur where ur.user_id=auth.uid() and ur.role in ('super_admin','finance_manager') and ur.hotel_id is null) then raise exception 'Finance access required' using errcode='42501';end if;
 return query select p.id,h.name,p.period_start,p.period_end,p.status,p.commission_paise,p.paid_at from public.hotel_payouts p join public.hotels h on h.id=p.hotel_id left join public.partner_commission_invoices i on i.payout_id=p.id where p.status='paid' and i.id is null order by p.paid_at desc nulls last limit 500;
end $$;
revoke all on function public.admin_get_gst_reconciliation_monthly(date,date) from public,anon;
revoke all on function public.admin_list_gst_invoice_gaps() from public,anon;
grant execute on function public.admin_get_gst_reconciliation_monthly(date,date) to authenticated;
grant execute on function public.admin_list_gst_invoice_gaps() to authenticated;