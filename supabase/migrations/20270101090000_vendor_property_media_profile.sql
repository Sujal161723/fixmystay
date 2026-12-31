-- Vendor property profile, room amenities and hotel media management.
create policy "Hotel owners manage own hotel photos" on public.hotel_photos
for all to authenticated
using (exists(select 1 from public.hotels h where h.id=hotel_photos.hotel_id and h.status='approved'::public.hotel_status and (h.owner_user_id=(select auth.uid()) or exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.hotel_id=h.id and ur.role='hotel_owner'::public.app_role))))
with check (exists(select 1 from public.hotels h where h.id=hotel_photos.hotel_id and h.status='approved'::public.hotel_status and (h.owner_user_id=(select auth.uid()) or exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.hotel_id=h.id and ur.role='hotel_owner'::public.app_role))));
create policy "Hotel partners read hotel photos" on storage.objects for select to authenticated
using (bucket_id='hotel-photos' and exists(select 1 from public.hotels h where (storage.foldername(name))[1]=h.id::text and (h.owner_user_id=(select auth.uid()) or exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.hotel_id=h.id and ur.role in ('hotel_owner','hotel_staff')))));
create policy "Hotel owners upload hotel photos" on storage.objects for insert to authenticated
with check (bucket_id='hotel-photos' and exists(select 1 from public.hotels h where (storage.foldername(name))[1]=h.id::text and h.status='approved'::public.hotel_status and (h.owner_user_id=(select auth.uid()) or exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.hotel_id=h.id and ur.role='hotel_owner'::public.app_role))));
create policy "Hotel owners delete hotel photos" on storage.objects for delete to authenticated
using (bucket_id='hotel-photos' and exists(select 1 from public.hotels h where (storage.foldername(name))[1]=h.id::text and (h.owner_user_id=(select auth.uid()) or exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.hotel_id=h.id and ur.role='hotel_owner'::public.app_role))));
