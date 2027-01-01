-- Permit an owner to clean up an unreferenced KYC object after its metadata insert fails.
-- Referenced documents cannot be deleted through this policy.
drop policy if exists "Hotel owners delete unreferenced private KYC uploads" on storage.objects;

create policy "Hotel owners delete unreferenced private KYC uploads"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'hotel-kyc'
  and exists (
    select 1
      from public.hotels h
     where h.id::text = (storage.foldername(objects.name))[1]
       and (
         h.owner_user_id = (select auth.uid())
         or exists (
           select 1
             from public.user_roles ur
            where ur.user_id = (select auth.uid())
              and ur.hotel_id = h.id
              and ur.role = 'hotel_owner'::public.app_role
         )
       )
  )
  and not exists (
    select 1
      from public.hotel_kyc_documents d
     where d.storage_path = objects.name
  )
);
