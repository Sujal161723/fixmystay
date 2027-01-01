alter table public.hotel_kyc_documents enable row level security;

drop policy if exists "Hotel owners view own KYC documents" on public.hotel_kyc_documents;
create policy "Hotel owners view own KYC documents"
on public.hotel_kyc_documents for select to authenticated
using (
 exists (select 1 from public.hotels h where h.id = hotel_kyc_documents.hotel_id and h.owner_user_id = (select auth.uid()))
 or exists (select 1 from public.user_roles ur where ur.user_id = (select auth.uid()) and ur.hotel_id = hotel_kyc_documents.hotel_id and ur.role = 'hotel_owner')
);

drop policy if exists "Hotel owners submit own KYC documents" on public.hotel_kyc_documents;
create policy "Hotel owners submit own KYC documents"
on public.hotel_kyc_documents for insert to authenticated
with check (
 uploaded_by = (select auth.uid())
 and verification_status = 'pending'
 and reviewed_by is null and reviewed_at is null
 and exists (
  select 1 from public.hotels h where h.id = hotel_kyc_documents.hotel_id
  and (h.owner_user_id = (select auth.uid()) or exists (
   select 1 from public.user_roles ur where ur.user_id = (select auth.uid()) and ur.hotel_id = h.id and ur.role = 'hotel_owner'
  ))
 )
);

drop policy if exists "Hotel owners upload private KYC files" on storage.objects;
create policy "Hotel owners upload private KYC files"
on storage.objects for insert to authenticated
with check (
 bucket_id = 'hotel-kyc'
 and exists (
  select 1 from public.hotels h
  where h.id::text = (storage.foldername(name))[1]
  and (h.owner_user_id = (select auth.uid()) or exists (
   select 1 from public.user_roles ur where ur.user_id = (select auth.uid()) and ur.hotel_id = h.id and ur.role = 'hotel_owner'
  ))
 )
);

drop policy if exists "Hotel owners read own private KYC files" on storage.objects;
create policy "Hotel owners read own private KYC files"
on storage.objects for select to authenticated
using (
 bucket_id = 'hotel-kyc'
 and exists (
  select 1 from public.hotels h
  where h.id::text = (storage.foldername(name))[1]
  and (h.owner_user_id = (select auth.uid()) or exists (
   select 1 from public.user_roles ur where ur.user_id = (select auth.uid()) and ur.hotel_id = h.id and ur.role = 'hotel_owner'
  ))
 )
);
