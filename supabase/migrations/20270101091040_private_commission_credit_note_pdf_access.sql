drop policy if exists partner_read_own_commission_credit_note_pdf on storage.objects;
create policy partner_read_own_commission_credit_note_pdf on storage.objects for select to authenticated
using(bucket_id='partner-invoices' and exists(select 1 from public.partner_commission_credit_notes c where c.id::text=(storage.foldername(name))[1] and private.is_hotel_partner(c.hotel_id)));
drop policy if exists super_admin_read_commission_credit_note_pdf on storage.objects;
create policy super_admin_read_commission_credit_note_pdf on storage.objects for select to authenticated
using(bucket_id='partner-invoices' and public.is_super_admin());