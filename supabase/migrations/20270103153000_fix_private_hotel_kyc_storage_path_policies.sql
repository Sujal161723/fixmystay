-- Correct private KYC storage ownership checks to inspect the uploaded object's path.
-- KYC objects are stored as <hotel_uuid>/<random_filename>.<extension>.

drop policy if exists "Hotel owners read own private KYC files" on storage.objects;
drop policy if exists "Hotel owners upload private KYC files" on storage.objects;

create policy "Hotel owners read own private KYC files"
on storage.objects
for select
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
);

create policy "Hotel owners upload private KYC files"
on storage.objects
for insert
to authenticated
with check (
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
);
