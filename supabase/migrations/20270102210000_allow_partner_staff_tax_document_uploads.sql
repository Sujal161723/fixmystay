-- Keep partner tax document upload/read permissions aligned with the partner
-- tax-profile workflow, which supports assigned hotel staff as well as owners.
alter policy "Hotel owners read own private KYC files" on storage.objects
using (
 bucket_id='hotel-kyc'
 and exists (
  select 1 from public.hotels h
  where h.id::text=(storage.foldername(storage.objects.name))[1]
   and (h.owner_user_id=(select auth.uid()) or exists (
    select 1 from public.user_roles ur
    where ur.user_id=(select auth.uid()) and ur.hotel_id=h.id
     and ur.role in ('hotel_owner','hotel_staff')
   ))
 )
);

alter policy "Hotel owners upload private KYC files" on storage.objects
with check (
 bucket_id='hotel-kyc'
 and exists (
  select 1 from public.hotels h
  where h.id::text=(storage.foldername(storage.objects.name))[1]
   and (h.owner_user_id=(select auth.uid()) or exists (
    select 1 from public.user_roles ur
    where ur.user_id=(select auth.uid()) and ur.hotel_id=h.id
     and ur.role in ('hotel_owner','hotel_staff')
   ))
 )
);

create or replace function public.partner_register_tax_document(
 p_document_type text,
 p_storage_path text,
 p_original_file_name text,
 p_mime_type text,
 p_file_size_bytes bigint
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
 v_hotel_id uuid;
 v_profile_id uuid;
 v_id uuid;
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if p_document_type not in ('gst_certificate','pan_card')
  or p_mime_type not in ('application/pdf','image/jpeg','image/png','image/webp')
  or p_file_size_bytes<=0 or p_file_size_bytes>10485760
  or length(trim(coalesce(p_original_file_name,''))) not between 1 and 180
 then raise exception 'Invalid tax document details' using errcode='22023'; end if;
 select h.id into v_hotel_id from public.hotels h
 where h.owner_user_id=auth.uid() order by h.created_at desc limit 1;
 if v_hotel_id is null then
  select ur.hotel_id into v_hotel_id from public.user_roles ur
  where ur.user_id=auth.uid() and ur.role in ('hotel_owner','hotel_staff')
   and ur.hotel_id is not null limit 1;
 end if;
 if v_hotel_id is null or not private.is_hotel_partner(v_hotel_id) then
  raise exception 'Hotel partner access required' using errcode='42501';
 end if;
 if split_part(p_storage_path,'/',1)<>v_hotel_id::text then
  raise exception 'Invalid private storage path' using errcode='42501';
 end if;
 select t.id into v_profile_id from public.hotel_partner_tax_profiles t where t.hotel_id=v_hotel_id;
 if v_profile_id is null then raise exception 'Submit your tax profile before uploading documents' using errcode='P0002'; end if;
 insert into public.hotel_partner_tax_documents(
  hotel_id,tax_profile_id,document_type,storage_path,original_file_name,mime_type,file_size_bytes,uploaded_by
 ) values(v_hotel_id,v_profile_id,p_document_type,p_storage_path,left(p_original_file_name,180),p_mime_type,p_file_size_bytes,auth.uid())
 returning id into v_id;
 update public.hotel_partner_tax_profiles set verification_status='pending',review_note=null,
  reviewed_by=null,reviewed_at=null,updated_at=now() where id=v_profile_id;
 return v_id;
end
$function$;
