create or replace function public.admin_get_gst_reconciliation_by_partner(p_from date default (date_trunc('year',current_date)::date),p_to date default current_date)
returns table(hotel_id uuid,hotel_name text,gstin text,tax_profile_status text,invoice_count bigint,invoice_taxable_paise bigint,invoice_cgst_paise bigint,invoice_sgst_paise bigint,invoice_igst_paise bigint,invoice_tax_paise bigint,credit_note_count bigint,credit_taxable_reduction_paise bigint,credit_tax_reduction_paise bigint,net_taxable_paise bigint,net_tax_paise bigint,paid_payouts_without_invoice bigint,missing_invoice_commission_paise bigint)
language plpgsql stable security definer set search_path=''
as $$
begin
 if auth.uid() is null or not exists(select 1 from public.user_roles ur where ur.user_id=auth.uid() and ur.role in ('super_admin','finance_manager') and ur.hotel_id is null) then raise exception 'Finance access required' using errcode='42501';end if;
 if p_from is null or p_to is null or p_from>p_to or p_to-p_from>1095 then raise exception 'Invalid reporting period (maximum three years)' using errcode='22023';end if;
 return query
 with invoice_totals as (select i.hotel_id,count(*)::bigint cnt,coalesce(sum(i.taxable_value_paise),0)::bigint taxable,coalesce(sum(i.cgst_paise),0)::bigint cgst,coalesce(sum(i.sgst_paise),0)::bigint sgst,coalesce(sum(i.igst_paise),0)::bigint igst,coalesce(sum(i.total_tax_paise),0)::bigint tax from public.partner_commission_invoices i where i.invoice_date between p_from and p_to group by i.hotel_id),
 credit_totals as (select c.hotel_id,count(*)::bigint cnt,coalesce(sum(c.taxable_reduction_paise),0)::bigint taxable,coalesce(sum(c.total_tax_reduction_paise),0)::bigint tax from public.partner_commission_credit_notes c where c.credit_note_date between p_from and p_to group by c.hotel_id),
 payout_gaps as (select p.hotel_id,count(*)::bigint cnt,coalesce(sum(p.commission_paise),0)::bigint commission from public.hotel_payouts p where p.status='paid' and p.paid_at>=p_from::timestamptz and p.paid_at<(p_to+1)::timestamptz and not exists(select 1 from public.partner_commission_invoices i where i.payout_id=p.id) group by p.hotel_id)
 select h.id,h.name,tp.gstin,tp.verification_status,coalesce(i.cnt,0),coalesce(i.taxable,0),coalesce(i.cgst,0),coalesce(i.sgst,0),coalesce(i.igst,0),coalesce(i.tax,0),coalesce(c.cnt,0),coalesce(c.taxable,0),coalesce(c.tax,0),coalesce(i.taxable,0)-coalesce(c.taxable,0),coalesce(i.tax,0)-coalesce(c.tax,0),coalesce(g.cnt,0),coalesce(g.commission,0)
 from public.hotels h left join public.hotel_partner_tax_profiles tp on tp.hotel_id=h.id left join invoice_totals i on i.hotel_id=h.id left join credit_totals c on c.hotel_id=h.id left join payout_gaps g on g.hotel_id=h.id
 where coalesce(i.cnt,0)>0 or coalesce(c.cnt,0)>0 or coalesce(g.cnt,0)>0 or tp.hotel_id is not null
 order by coalesce(g.cnt,0) desc,coalesce(i.tax,0)-coalesce(c.tax,0) desc,h.name;
end $$;
revoke all on function public.admin_get_gst_reconciliation_by_partner(date,date) from public,anon;
grant execute on function public.admin_get_gst_reconciliation_by_partner(date,date) to authenticated;