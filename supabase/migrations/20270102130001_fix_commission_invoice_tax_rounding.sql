create or replace function public.partner_create_commission_invoice(p_payout_id uuid)
returns uuid language plpgsql security definer set search_path=''
as $$
declare p public.hotel_payouts%rowtype;t public.hotel_partner_tax_profiles%rowtype;s public.platform_tax_invoice_settings%rowtype;v_id uuid;v_num text;v_cgst bigint:=0;v_sgst bigint:=0;v_igst bigint:=0;v_tax bigint:=0;v_total bigint;v_recipient_code text;
begin
 select * into p from public.hotel_payouts where id=p_payout_id;
 if not found or not private.is_hotel_partner(p.hotel_id) then raise exception 'Payout not found or access denied' using errcode='42501';end if;
 if p.status<>'paid' then raise exception 'Only paid settlements can generate commission invoices' using errcode='22023';end if;
 select * into t from public.hotel_partner_tax_profiles where hotel_id=p.hotel_id and verification_status='approved';
 if not found then raise exception 'Partner tax profile must be approved before invoice generation' using errcode='22023';end if;
 select * into s from public.platform_tax_invoice_settings where id=true and enabled=true;
 if not found then raise exception 'Platform GST invoice settings are not configured by Super Admin' using errcode='22023';end if;
 if exists(select 1 from public.partner_commission_invoices where payout_id=p.id) then select id into v_id from public.partner_commission_invoices where payout_id=p.id;return v_id;end if;
 if t.tax_registration_type in ('registered','composition') and (t.gstin is null or not exists(select 1 from public.hotel_partner_tax_documents d where d.tax_profile_id=t.id and d.document_type='gst_certificate' and d.verification_status='approved')) then raise exception 'Approved GST certificate is required for registered partner' using errcode='22023';end if;
 if not exists(select 1 from public.hotel_partner_tax_documents d where d.tax_profile_id=t.id and d.document_type='pan_card' and d.verification_status='approved') then raise exception 'Approved PAN proof is required' using errcode='22023';end if;
 v_recipient_code:=case when t.gstin is not null then left(t.gstin,2) else case upper(trim(t.state))
 when 'ANDHRA PRADESH' then '37' when 'ARUNACHAL PRADESH' then '12' when 'ASSAM' then '18' when 'BIHAR' then '10' when 'CHHATTISGARH' then '22' when 'GOA' then '30' when 'GUJARAT' then '24' when 'HARYANA' then '06' when 'HIMACHAL PRADESH' then '02' when 'JHARKHAND' then '20' when 'KARNATAKA' then '29' when 'KERALA' then '32' when 'MADHYA PRADESH' then '23' when 'MAHARASHTRA' then '27' when 'MANIPUR' then '14' when 'MEGHALAYA' then '17' when 'MIZORAM' then '15' when 'NAGALAND' then '13' when 'ODISHA' then '21' when 'PUNJAB' then '03' when 'RAJASTHAN' then '08' when 'SIKKIM' then '11' when 'TAMIL NADU' then '33' when 'TELANGANA' then '36' when 'TRIPURA' then '16' when 'UTTAR PRADESH' then '09' when 'UTTARAKHAND' then '05' when 'WEST BENGAL' then '19' when 'DELHI' then '07' when 'JAMMU AND KASHMIR' then '01' when 'LADAKH' then '38' when 'PUDUCHERRY' then '34' when 'CHANDIGARH' then '04' when 'ANDAMAN AND NICOBAR ISLANDS' then '35' when 'DADRA AND NAGAR HAVELI AND DAMAN AND DIU' then '26' when 'LAKSHADWEEP' then '31' else null end end;
 if v_recipient_code is null then raise exception 'Partner state code could not be determined; correct tax profile state before invoicing' using errcode='22023';end if;
 -- Round total GST once at invoice level to avoid a one-paise over/undercharge
 -- caused by independently rounding CGST and SGST halves.
 v_tax:=round(p.commission_paise::numeric*s.gst_rate_bps/10000)::bigint;
 if v_recipient_code=s.supplier_state_code then
  v_cgst:=v_tax/2;
  v_sgst:=v_tax-v_cgst;
 else
  v_igst:=v_tax;
 end if;
 v_total:=p.commission_paise+v_tax;
 v_num:='FMS-COM-'||to_char(current_date,'YYYY')||'-'||lpad(nextval('public.partner_commission_invoice_seq')::text,7,'0');
 insert into public.partner_commission_invoices(payout_id,hotel_id,invoice_number,supplier_legal_name,supplier_gstin,supplier_address,supplier_state,supplier_state_code,recipient_legal_name,recipient_gstin,recipient_address,recipient_state,recipient_state_code,sac_code,taxable_value_paise,gst_rate_bps,cgst_paise,sgst_paise,igst_paise,total_tax_paise,invoice_total_paise,created_by)
 values(p.id,p.hotel_id,v_num,s.supplier_legal_name,s.supplier_gstin,s.supplier_address,s.supplier_state,s.supplier_state_code,t.legal_business_name,t.gstin,t.billing_address,t.state,v_recipient_code,s.sac_code,p.commission_paise,s.gst_rate_bps,v_cgst,v_sgst,v_igst,v_tax,v_total,auth.uid()) returning id into v_id;
 return v_id;
end $$;
revoke all on function public.partner_create_commission_invoice(uuid) from public,anon;
grant execute on function public.partner_create_commission_invoice(uuid) to authenticated;

-- Keep stored invoice arithmetic internally consistent.
alter table public.partner_commission_invoices
  drop constraint if exists partner_commission_invoice_tax_sum_check;
alter table public.partner_commission_invoices
  add constraint partner_commission_invoice_tax_sum_check
  check (total_tax_paise = cgst_paise + sgst_paise + igst_paise);

alter table public.partner_commission_invoices
  drop constraint if exists partner_commission_invoice_total_check;
alter table public.partner_commission_invoices
  add constraint partner_commission_invoice_total_check
  check (invoice_total_paise = taxable_value_paise + total_tax_paise);

alter table public.partner_commission_invoices
  drop constraint if exists partner_commission_invoice_tax_split_check;
alter table public.partner_commission_invoices
  add constraint partner_commission_invoice_tax_split_check
  check (
    (igst_paise = 0 and cgst_paise >= 0 and sgst_paise >= 0)
    or (cgst_paise = 0 and sgst_paise = 0 and igst_paise >= 0)
  );
