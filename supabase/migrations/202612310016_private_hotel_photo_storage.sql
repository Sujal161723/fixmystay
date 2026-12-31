-- Private hotel photo storage. Only the verified Super Admin can upload, view and delete originals.
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('hotel-photos','hotel-photos',false,10485760,array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public=false,file_size_limit=10485760,allowed_mime_types=array['image/jpeg','image/png','image/webp'];
create policy "Super admins upload hotel photos" on storage.objects for insert to authenticated
with check (bucket_id='hotel-photos' and public.is_super_admin());
create policy "Super admins read hotel photos" on storage.objects for select to authenticated
using (bucket_id='hotel-photos' and public.is_super_admin());
create policy "Super admins delete hotel photos" on storage.objects for delete to authenticated
using (bucket_id='hotel-photos' and public.is_super_admin());
