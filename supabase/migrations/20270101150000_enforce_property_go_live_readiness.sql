create or replace function public.guard_hotel_go_live_readiness()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_missing text[]:='{}'::text[];
begin
 if new.status='approved' and old.status is distinct from new.status then
  if length(btrim(coalesce(new.name,'')))<3 then v_missing:=array_append(v_missing,'Property name');end if;
  if length(btrim(coalesce(new.address,'')))<8 then v_missing:=array_append(v_missing,'Complete property address');end if;
  if length(btrim(coalesce(new.city,'')))<2 then v_missing:=array_append(v_missing,'City');end if;
  if length(btrim(coalesce(new.description,'')))<10 then v_missing:=array_append(v_missing,'Property description');end if;
  if not exists(select 1 from public.hotel_kyc_documents d where d.hotel_id=new.id and d.document_type='business_registration' and d.verification_status='approved') then v_missing:=array_append(v_missing,'Approved business registration');end if;
  if not exists(select 1 from public.hotel_kyc_documents d where d.hotel_id=new.id and d.document_type='owner_identity' and d.verification_status='approved') then v_missing:=array_append(v_missing,'Approved owner identity');end if;
  if not exists(select 1 from public.hotel_kyc_documents d where d.hotel_id=new.id and d.document_type='address_proof' and d.verification_status='approved') then v_missing:=array_append(v_missing,'Approved property address proof');end if;
  if not exists(select 1 from public.room_categories c where c.hotel_id=new.id and c.active) then v_missing:=array_append(v_missing,'Active room category');end if;
  if not exists(select 1 from public.rooms r join public.room_categories c on c.id=r.room_category_id and c.hotel_id=r.hotel_id and c.active where r.hotel_id=new.id and r.active) then v_missing:=array_append(v_missing,'Active room linked to an active category');end if;
  if not exists(select 1 from public.rate_plans rp join public.room_categories c on c.id=rp.room_category_id and c.hotel_id=rp.hotel_id and c.active where rp.hotel_id=new.id and rp.active and rp.price_paise>0) then v_missing:=array_append(v_missing,'Active priced rate plan');end if;
  if not exists(select 1 from public.hotel_photos p where p.hotel_id=new.id) then v_missing:=array_append(v_missing,'At least one property photo');end if;
  if cardinality(v_missing)>0 then raise exception 'Property cannot go live. Complete: %',array_to_string(v_missing,', ') using errcode='23514';end if;
 end if;return new;
end $$;
drop trigger if exists hotels_go_live_readiness_guard on public.hotels;
create trigger hotels_go_live_readiness_guard before update of status on public.hotels for each row execute function public.guard_hotel_go_live_readiness();
create or replace function public.admin_get_hotel_go_live_checklist(p_hotel_id uuid)
returns table(check_key text,check_label text,is_complete boolean,detail text)
language plpgsql stable security definer set search_path=''
as $$
begin
 if auth.uid() is null or not exists(select 1 from public.user_roles r where r.user_id=auth.uid() and r.role='super_admin' and r.hotel_id is null) then raise exception 'Super Admin access required' using errcode='42501';end if;
 if not exists(select 1 from public.hotels h where h.id=p_hotel_id) then raise exception 'Property not found' using errcode='P0002';end if;
 return query
 select 'profile','Complete property profile',length(btrim(coalesce(h.name,'')))>=3 and length(btrim(coalesce(h.address,'')))>=8 and length(btrim(coalesce(h.city,'')))>=2 and length(btrim(coalesce(h.description,'')))>=10,case when length(btrim(coalesce(h.name,'')))>=3 and length(btrim(coalesce(h.address,'')))>=8 and length(btrim(coalesce(h.city,'')))>=2 and length(btrim(coalesce(h.description,'')))>=10 then 'Name, address, city and description complete' else 'Add a valid name, address, city and description' end from public.hotels h where h.id=p_hotel_id
 union all select 'kyc_business','Business registration approved',exists(select 1 from public.hotel_kyc_documents d where d.hotel_id=p_hotel_id and d.document_type='business_registration' and d.verification_status='approved'),'Business registration must be approved by an admin'
 union all select 'kyc_owner','Owner identity approved',exists(select 1 from public.hotel_kyc_documents d where d.hotel_id=p_hotel_id and d.document_type='owner_identity' and d.verification_status='approved'),'Owner identity document must be approved'
 union all select 'kyc_address','Address proof approved',exists(select 1 from public.hotel_kyc_documents d where d.hotel_id=p_hotel_id and d.document_type='address_proof' and d.verification_status='approved'),'Property address proof must be approved'
 union all select 'category','Active room category exists',exists(select 1 from public.room_categories c where c.hotel_id=p_hotel_id and c.active),'Create and activate at least one room category'
 union all select 'room','Active physical room exists',exists(select 1 from public.rooms r join public.room_categories c on c.id=r.room_category_id and c.hotel_id=r.hotel_id and c.active where r.hotel_id=p_hotel_id and r.active),'Add an active room linked to an active category'
 union all select 'rate','Active priced rate plan exists',exists(select 1 from public.rate_plans rp join public.room_categories c on c.id=rp.room_category_id and c.hotel_id=rp.hotel_id and c.active where rp.hotel_id=p_hotel_id and rp.active and rp.price_paise>0),'Add an active rate plan with a positive price'
 union all select 'photo','Property photo exists',exists(select 1 from public.hotel_photos p where p.hotel_id=p_hotel_id),'Upload at least one property photo';
end $$;
revoke all on function public.admin_get_hotel_go_live_checklist(uuid) from public,anon;
grant execute on function public.admin_get_hotel_go_live_checklist(uuid) to authenticated;