create table if not exists public.hotel_payout_bank_profile_history (
 id uuid primary key default gen_random_uuid(), profile_id uuid not null references public.hotel_payout_bank_profiles(id) on delete cascade,
 hotel_id uuid not null references public.hotels(id) on delete cascade,
 event_type text not null check (event_type in ('created','details_changed','reviewed')),
 previous_snapshot jsonb, current_snapshot jsonb not null, actor_user_id uuid references auth.users(id),
 created_at timestamptz not null default now()
);
create index if not exists hotel_payout_bank_profile_history_profile_created_idx on public.hotel_payout_bank_profile_history(profile_id,created_at desc);
alter table public.hotel_payout_bank_profile_history enable row level security;
revoke all on public.hotel_payout_bank_profile_history from anon,authenticated;
grant select,insert on public.hotel_payout_bank_profile_history to service_role;
create or replace function public.log_hotel_payout_bank_profile_history()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_old jsonb; v_new jsonb; v_event text;
begin
 v_new:=jsonb_build_object('account_holder_name',new.account_holder_name,'bank_name',new.bank_name,'ifsc_code',new.ifsc_code,'account_last4',new.account_last4,'beneficiary_reference',new.beneficiary_reference,'verification_status',new.verification_status,'review_note',new.review_note);
 if tg_op='INSERT' then
  insert into public.hotel_payout_bank_profile_history(profile_id,hotel_id,event_type,previous_snapshot,current_snapshot,actor_user_id) values(new.id,new.hotel_id,'created',null,v_new,auth.uid());
  return new;
 end if;
 v_old:=jsonb_build_object('account_holder_name',old.account_holder_name,'bank_name',old.bank_name,'ifsc_code',old.ifsc_code,'account_last4',old.account_last4,'beneficiary_reference',old.beneficiary_reference,'verification_status',old.verification_status,'review_note',old.review_note);
 if v_old is distinct from v_new then
  v_event:=case when old.account_holder_name is distinct from new.account_holder_name or old.bank_name is distinct from new.bank_name or old.ifsc_code is distinct from new.ifsc_code or old.account_last4 is distinct from new.account_last4 or old.beneficiary_reference is distinct from new.beneficiary_reference then 'details_changed' else 'reviewed' end;
  insert into public.hotel_payout_bank_profile_history(profile_id,hotel_id,event_type,previous_snapshot,current_snapshot,actor_user_id) values(new.id,new.hotel_id,v_event,v_old,v_new,auth.uid());
 end if;
 return new;
end $$;
drop trigger if exists hotel_payout_bank_profile_history_trigger on public.hotel_payout_bank_profiles;
create trigger hotel_payout_bank_profile_history_trigger after insert or update on public.hotel_payout_bank_profiles for each row execute function public.log_hotel_payout_bank_profile_history();
create or replace function public.partner_list_payout_bank_profile_history()
returns table(event_type text,previous_snapshot jsonb,current_snapshot jsonb,created_at timestamptz)
language plpgsql security definer set search_path=''
as $$
declare v_hotel uuid; v_user uuid:=auth.uid();
begin
 if v_user is null then raise exception 'Authentication required'; end if;
 select h.id into v_hotel from public.hotels h where h.owner_user_id=v_user order by h.created_at desc limit 1;
 if v_hotel is null then select ur.hotel_id into v_hotel from public.user_roles ur where ur.user_id=v_user and ur.role='hotel_owner' limit 1; end if;
 if v_hotel is null then raise exception 'Hotel owner access required'; end if;
 return query select x.event_type,x.previous_snapshot,x.current_snapshot,x.created_at from public.hotel_payout_bank_profile_history x where x.hotel_id=v_hotel order by x.created_at desc limit 50;
end $$;
revoke all on function public.partner_list_payout_bank_profile_history() from public,anon;
grant execute on function public.partner_list_payout_bank_profile_history() to authenticated;
create or replace function public.admin_list_payout_bank_profile_history(p_profile_id uuid)
returns table(event_type text,previous_snapshot jsonb,current_snapshot jsonb,actor_user_id uuid,created_at timestamptz)
language plpgsql security definer set search_path=''
as $$
begin
 if not exists(select 1 from public.user_roles ur where ur.user_id=auth.uid() and ur.role='super_admin' and ur.hotel_id is null) then raise exception 'Super Admin access required'; end if;
 return query select x.event_type,x.previous_snapshot,x.current_snapshot,x.actor_user_id,x.created_at from public.hotel_payout_bank_profile_history x where x.profile_id=p_profile_id order by x.created_at desc limit 50;
end $$;
revoke all on function public.admin_list_payout_bank_profile_history(uuid) from public,anon;
grant execute on function public.admin_list_payout_bank_profile_history(uuid) to authenticated;