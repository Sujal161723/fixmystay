create table if not exists public.hotel_payout_bank_profiles (
 id uuid primary key default gen_random_uuid(), hotel_id uuid not null references public.hotels(id) on delete cascade,
 account_holder_name text not null check (char_length(account_holder_name) between 2 and 120),
 bank_name text not null check (char_length(bank_name) between 2 and 120),
 ifsc_code text not null check (ifsc_code ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
 account_last4 text not null check (account_last4 ~ '^[0-9]{4}$'), beneficiary_reference text,
 verification_status text not null default 'pending' check (verification_status in ('pending','approved','rejected','on_hold')),
 review_note text, submitted_by uuid not null references auth.users(id), reviewed_by uuid references auth.users(id),
 reviewed_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 constraint hotel_payout_bank_profiles_hotel_unique unique(hotel_id),
 constraint bank_beneficiary_reference_length check (beneficiary_reference is null or char_length(beneficiary_reference) between 3 and 160)
);
alter table public.hotel_payout_bank_profiles enable row level security;
revoke all on public.hotel_payout_bank_profiles from anon, authenticated;
grant select,insert,update,delete on public.hotel_payout_bank_profiles to service_role;
create or replace function public.partner_submit_payout_bank_profile(p_account_holder_name text,p_bank_name text,p_ifsc_code text,p_account_last4 text,p_beneficiary_reference text default null)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_user uuid := auth.uid(); v_hotel uuid; v_id uuid;
begin
 if v_user is null then raise exception 'Authentication required'; end if;
 if char_length(trim(p_account_holder_name)) not between 2 and 120 or char_length(trim(p_bank_name)) not between 2 and 120
 or upper(trim(p_ifsc_code)) !~ '^[A-Z]{4}0[A-Z0-9]{6}$' or trim(p_account_last4) !~ '^[0-9]{4}$'
 or (p_beneficiary_reference is not null and char_length(trim(p_beneficiary_reference)) not between 3 and 160)
 then raise exception 'Enter valid bank details'; end if;
 select h.id into v_hotel from public.hotels h where h.owner_user_id=v_user and h.status='approved' order by h.created_at desc limit 1;
 if v_hotel is null then select h.id into v_hotel from public.user_roles ur join public.hotels h on h.id=ur.hotel_id where ur.user_id=v_user and ur.role='hotel_owner' and h.status='approved' limit 1; end if;
 if v_hotel is null then raise exception 'Approved hotel owner access required'; end if;
 insert into public.hotel_payout_bank_profiles(hotel_id,account_holder_name,bank_name,ifsc_code,account_last4,beneficiary_reference,verification_status,review_note,submitted_by,reviewed_by,reviewed_at,updated_at)
 values(v_hotel,trim(p_account_holder_name),trim(p_bank_name),upper(trim(p_ifsc_code)),trim(p_account_last4),nullif(trim(coalesce(p_beneficiary_reference,'')),''),'pending',null,v_user,null,null,now())
 on conflict(hotel_id) do update set account_holder_name=excluded.account_holder_name,bank_name=excluded.bank_name,ifsc_code=excluded.ifsc_code,account_last4=excluded.account_last4,beneficiary_reference=excluded.beneficiary_reference,verification_status='pending',review_note=null,submitted_by=v_user,reviewed_by=null,reviewed_at=null,updated_at=now()
 returning id into v_id; return v_id;
end $$;
revoke all on function public.partner_submit_payout_bank_profile(text,text,text,text,text) from public,anon;
grant execute on function public.partner_submit_payout_bank_profile(text,text,text,text,text) to authenticated;
create or replace function public.admin_list_payout_bank_profiles()
returns table(id uuid,hotel_id uuid,hotel_name text,city text,account_holder_name text,bank_name text,ifsc_code text,account_last4 text,beneficiary_reference text,verification_status text,review_note text,created_at timestamptz)
language plpgsql security definer set search_path=''
as $$
begin
 if not exists(select 1 from public.user_roles ur where ur.user_id=auth.uid() and ur.role='super_admin' and ur.hotel_id is null) then raise exception 'Super Admin access required'; end if;
 return query select b.id,b.hotel_id,h.name,h.city,b.account_holder_name,b.bank_name,b.ifsc_code,b.account_last4,b.beneficiary_reference,b.verification_status,b.review_note,b.created_at from public.hotel_payout_bank_profiles b join public.hotels h on h.id=b.hotel_id order by b.created_at desc limit 300;
end $$;
revoke all on function public.admin_list_payout_bank_profiles() from public,anon;
grant execute on function public.admin_list_payout_bank_profiles() to authenticated;
create or replace function public.admin_review_payout_bank_profile(p_profile_id uuid,p_status text,p_note text default null)
returns void language plpgsql security definer set search_path=''
as $$
begin
 if not exists(select 1 from public.user_roles ur where ur.user_id=auth.uid() and ur.role='super_admin' and ur.hotel_id is null) then raise exception 'Super Admin access required'; end if;
 if p_status not in ('approved','rejected','on_hold') then raise exception 'Invalid review status'; end if;
 if p_status='rejected' and char_length(trim(coalesce(p_note,'')))<5 then raise exception 'A rejection reason is required'; end if;
 update public.hotel_payout_bank_profiles set verification_status=p_status,review_note=nullif(left(trim(coalesce(p_note,'')),500),''),reviewed_by=auth.uid(),reviewed_at=now(),updated_at=now() where id=p_profile_id and verification_status='pending';
 if not found then raise exception 'Pending bank profile not found'; end if;
 insert into public.admin_audit_logs(actor_user_id,action,entity_type,entity_id,details) values(auth.uid(),'hotel_payout_bank_profile_reviewed','hotel_payout_bank_profile',p_profile_id,jsonb_build_object('status',p_status,'note',nullif(left(trim(coalesce(p_note,'')),500),'')));
end $$;
revoke all on function public.admin_review_payout_bank_profile(uuid,text,text) from public,anon;
grant execute on function public.admin_review_payout_bank_profile(uuid,text,text) to authenticated;