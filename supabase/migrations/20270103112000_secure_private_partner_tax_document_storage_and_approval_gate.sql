insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('hotel-kyc','hotel-kyc',false,10485760,array['application/pdf','image/jpeg','image/png','image/webp'])
on conflict(id) do update set public=false,file_size_limit=10485760,allowed_mime_types=excluded.allowed_mime_types;

drop policy if exists "Hotel owners upload private KYC files" on storage.objects;
create policy "Hotel owners upload private KYC files" on storage.objects for insert to authenticated
with check(bucket_id='hotel-kyc' and exists(
 select 1 from public.hotels h where h.id::text=(storage.foldername(name))[1]
 and (h.owner_user_id=(select auth.uid()) or exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.hotel_id=h.id and ur.role='hotel_owner'))
));
drop policy if exists "Hotel owners read own private KYC files" on storage.objects;
create policy "Hotel owners read own private KYC files" on storage.objects for select to authenticated
using(bucket_id='hotel-kyc' and exists(
 select 1 from public.hotels h where h.id::text=(storage.foldername(name))[1]
 and (h.owner_user_id=(select auth.uid()) or exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.hotel_id=h.id and ur.role='hotel_owner'))
));
drop policy if exists "Super admins can view private hotel KYC files" on storage.objects;
create policy "Super admins can view private hotel KYC files" on storage.objects for select to authenticated
using(bucket_id='hotel-kyc' and public.is_super_admin());

create or replace function public.admin_review_partner_tax_profile(p_profile_id uuid,p_status text,p_review_note text default null)
returns void language plpgsql security definer set search_path=''
as $$
declare v_profile public.hotel_partner_tax_profiles%rowtype;
begin
 if auth.uid() is null or not exists(select 1 from public.user_roles ur where ur.user_id=auth.uid() and ur.role='super_admin' and ur.hotel_id is null) then raise exception 'Super Admin access required' using errcode='42501'; end if;
 if p_status not in ('approved','rejected','on_hold') then raise exception 'Invalid review status' using errcode='22023'; end if;
 if p_status='rejected' and length(trim(coalesce(p_review_note,'')))<3 then raise exception 'A rejection reason is required' using errcode='22023'; end if;
 select * into v_profile from public.hotel_partner_tax_profiles where id=p_profile_id for update;
 if not found then raise exception 'Tax profile not found' using errcode='P0002'; end if;
 if p_status='approved' then
  if not exists(select 1 from public.hotel_partner_tax_documents d where d.tax_profile_id=v_profile.id and d.document_type='pan_card' and d.verification_status='approved') then
   raise exception 'Approve the PAN proof document before approving this tax profile' using errcode='22023';
  end if;
  if v_profile.tax_registration_type in ('registered','composition') and not exists(select 1 from public.hotel_partner_tax_documents d where d.tax_profile_id=v_profile.id and d.document_type='gst_certificate' and d.verification_status='approved') then
   raise exception 'Approve the GST certificate before approving this tax profile' using errcode='22023';
  end if;
 end if;
 update public.hotel_partner_tax_profiles set verification_status=p_status,review_note=nullif(trim(coalesce(p_review_note,'')),''),reviewed_by=auth.uid(),reviewed_at=now(),updated_at=now() where id=p_profile_id;
end $$;
revoke all on function public.admin_review_partner_tax_profile(uuid,text,text) from public,anon;
grant execute on function public.admin_review_partner_tax_profile(uuid,text,text) to authenticated;