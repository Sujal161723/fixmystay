create table if not exists public.hotel_partner_tax_profiles (
 id uuid primary key default gen_random_uuid(),
 hotel_id uuid not null unique references public.hotels(id) on delete cascade,
 legal_business_name text not null,
 pan_number text,
 gstin text,
 billing_address text not null,
 city text not null,
 state text not null,
 pincode text not null,
 tax_registration_type text not null default 'unregistered'
  check (tax_registration_type in ('registered','composition','unregistered')),
 verification_status text not null default 'pending'
  check (verification_status in ('pending','approved','rejected','on_hold')),
 review_note text,
 submitted_by uuid not null references auth.users(id),
 reviewed_by uuid references auth.users(id),
 reviewed_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 constraint hotel_tax_pan_format check (pan_number is null or pan_number ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
 constraint hotel_tax_gstin_format check (gstin is null or gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
 constraint hotel_tax_pincode_format check (pincode ~ '^[0-9]{6}$'),
 constraint hotel_tax_gstin_required check (tax_registration_type='unregistered' or gstin is not null)
);
create unique index if not exists hotel_partner_tax_profiles_gstin_uidx
 on public.hotel_partner_tax_profiles(gstin) where gstin is not null;
alter table public.hotel_partner_tax_profiles enable row level security;
drop policy if exists hotel_partner_tax_profiles_read_own on public.hotel_partner_tax_profiles;
create policy hotel_partner_tax_profiles_read_own on public.hotel_partner_tax_profiles
 for select to authenticated using (private.is_hotel_partner(hotel_id));
drop policy if exists hotel_partner_tax_profiles_admin_all on public.hotel_partner_tax_profiles;
create policy hotel_partner_tax_profiles_admin_all on public.hotel_partner_tax_profiles
 for all to authenticated using (exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role='super_admin' and ur.hotel_id is null))
 with check (exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role='super_admin' and ur.hotel_id is null));
revoke all on public.hotel_partner_tax_profiles from anon,authenticated;
grant select on public.hotel_partner_tax_profiles to authenticated;

create or replace function public.partner_get_own_tax_profile()
returns table(id uuid,hotel_id uuid,legal_business_name text,pan_number text,gstin text,billing_address text,city text,state text,pincode text,tax_registration_type text,verification_status text,review_note text,updated_at timestamptz)
language sql stable security definer set search_path=''
as $$
 select t.id,t.hotel_id,t.legal_business_name,t.pan_number,t.gstin,t.billing_address,t.city,t.state,t.pincode,t.tax_registration_type,t.verification_status,t.review_note,t.updated_at
 from public.hotel_partner_tax_profiles t where private.is_hotel_partner(t.hotel_id)
 order by t.updated_at desc limit 1
$$;
create or replace function public.partner_submit_tax_profile(
 p_legal_business_name text,p_pan_number text,p_gstin text,p_billing_address text,
 p_city text,p_state text,p_pincode text,p_tax_registration_type text
) returns uuid language plpgsql security definer set search_path=''
as $$
declare v_hotel_id uuid; v_id uuid; v_pan text; v_gstin text;
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
 select h.id into v_hotel_id from public.hotels h where h.owner_user_id=auth.uid()
 order by h.created_at desc limit 1;
 if v_hotel_id is null then
  select ur.hotel_id into v_hotel_id from public.user_roles ur
  where ur.user_id=auth.uid() and ur.role in ('hotel_owner','hotel_staff') and ur.hotel_id is not null limit 1;
 end if;
 if v_hotel_id is null or not private.is_hotel_partner(v_hotel_id) then raise exception 'No eligible partner property found' using errcode='42501'; end if;
 v_pan:=nullif(upper(trim(coalesce(p_pan_number,''))),'');
 v_gstin:=nullif(upper(trim(coalesce(p_gstin,''))),'');
 if length(trim(coalesce(p_legal_business_name,''))) not between 2 and 160
  or length(trim(coalesce(p_billing_address,''))) not between 5 and 300
  or length(trim(coalesce(p_city,''))) not between 2 and 100
  or length(trim(coalesce(p_state,''))) not between 2 and 100
  or coalesce(p_pincode,'') !~ '^[0-9]{6}$'
  or (v_pan is not null and v_pan !~ '^[A-Z]{5}[0-9]{4}[A-Z]$')
  or (v_gstin is not null and v_gstin !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$')
  or p_tax_registration_type not in ('registered','composition','unregistered')
  or (p_tax_registration_type in ('registered','composition') and v_gstin is null)
 then raise exception 'Please enter valid business and tax details' using errcode='22023'; end if;
 insert into public.hotel_partner_tax_profiles(hotel_id,legal_business_name,pan_number,gstin,billing_address,city,state,pincode,tax_registration_type,verification_status,review_note,submitted_by,reviewed_by,reviewed_at)
 values(v_hotel_id,trim(p_legal_business_name),v_pan,v_gstin,trim(p_billing_address),trim(p_city),trim(p_state),p_pincode,p_tax_registration_type,'pending',null,auth.uid(),null,null)
 on conflict(hotel_id) do update set legal_business_name=excluded.legal_business_name,pan_number=excluded.pan_number,gstin=excluded.gstin,billing_address=excluded.billing_address,city=excluded.city,state=excluded.state,pincode=excluded.pincode,tax_registration_type=excluded.tax_registration_type,verification_status='pending',review_note=null,submitted_by=auth.uid(),reviewed_by=null,reviewed_at=null,updated_at=now()
 returning id into v_id;
 return v_id;
end $$;
revoke all on function public.partner_get_own_tax_profile() from public,anon;
revoke all on function public.partner_submit_tax_profile(text,text,text,text,text,text,text,text) from public,anon;
grant execute on function public.partner_get_own_tax_profile() to authenticated;
grant execute on function public.partner_submit_tax_profile(text,text,text,text,text,text,text,text) to authenticated;

create or replace function public.admin_list_partner_tax_profiles()
returns table(id uuid,hotel_id uuid,hotel_name text,city text,legal_business_name text,pan_number text,gstin text,billing_address text,billing_city text,billing_state text,pincode text,tax_registration_type text,verification_status text,review_note text,updated_at timestamptz)
language plpgsql stable security definer set search_path=''
as $$
begin
 if auth.uid() is null or not exists(select 1 from public.user_roles ur where ur.user_id=auth.uid() and ur.role='super_admin' and ur.hotel_id is null) then
  raise exception 'Super Admin access required' using errcode='42501';
 end if;
 return query select t.id,t.hotel_id,h.name,h.city,t.legal_business_name,t.pan_number,t.gstin,t.billing_address,t.city,t.state,t.pincode,t.tax_registration_type,t.verification_status,t.review_note,t.updated_at
 from public.hotel_partner_tax_profiles t join public.hotels h on h.id=t.hotel_id order by t.updated_at desc;
end $$;
revoke all on function public.admin_list_partner_tax_profiles() from public,anon;
grant execute on function public.admin_list_partner_tax_profiles() to authenticated;