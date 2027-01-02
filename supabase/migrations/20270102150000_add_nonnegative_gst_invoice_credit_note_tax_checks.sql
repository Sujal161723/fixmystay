-- Keep GST invoice and credit-note tax components non-negative and prevent
-- mixing intra-state CGST/SGST with inter-state IGST in a single document.
do $$
begin
 if not exists(select 1 from pg_constraint where conrelid='public.partner_commission_invoices'::regclass and conname='partner_commission_invoice_tax_components_nonnegative') then
  alter table public.partner_commission_invoices
   add constraint partner_commission_invoice_tax_components_nonnegative
   check (cgst_paise>=0 and sgst_paise>=0 and igst_paise>=0 and total_tax_paise>=0);
 end if;
 if not exists(select 1 from pg_constraint where conrelid='public.partner_commission_credit_notes'::regclass and conname='partner_commission_credit_note_tax_components_nonnegative') then
  alter table public.partner_commission_credit_notes
   add constraint partner_commission_credit_note_tax_components_nonnegative
   check (cgst_reduction_paise>=0 and sgst_reduction_paise>=0 and igst_reduction_paise>=0 and total_tax_reduction_paise>=0);
 end if;
 if not exists(select 1 from pg_constraint where conrelid='public.partner_commission_credit_notes'::regclass and conname='partner_commission_credit_note_tax_split_check') then
  alter table public.partner_commission_credit_notes
   add constraint partner_commission_credit_note_tax_split_check
   check (
    (igst_reduction_paise=0 and cgst_reduction_paise>=0 and sgst_reduction_paise>=0)
    or (cgst_reduction_paise=0 and sgst_reduction_paise=0 and igst_reduction_paise>=0)
   );
 end if;
end $$;
