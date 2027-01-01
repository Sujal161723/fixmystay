create table if not exists public.room_inventory_blocks(
 id uuid primary key default gen_random_uuid(),hotel_id uuid not null references public.hotels(id) on delete cascade,room_id uuid not null references public.rooms(id) on delete cascade,starts_at timestamptz not null,ends_at timestamptz not null,reason text not null check(length(btrim(reason)) between 3 and 300),status text not null default 'active' check(status in ('active','released')),created_by uuid not null references auth.users(id),released_by uuid references auth.users(id),released_at timestamptz,created_at timestamptz not null default now(),check(ends_at>starts_at),check(ends_at>now() or status='released'));
create index if not exists room_inventory_blocks_hotel_window_idx on public.room_inventory_blocks(hotel_id,starts_at,ends_at) where status='active';
alter table public.room_inventory_blocks enable row level security;
revoke all on public.room_inventory_blocks from anon,authenticated;
create extension if not exists btree_gist;
alter table public.room_inventory_blocks drop constraint if exists room_inventory_blocks_no_overlap;
alter table public.room_inventory_blocks add constraint room_inventory_blocks_no_overlap exclude using gist(room_id with =,tstzrange(starts_at,ends_at,'[)') with &&) where(status='active');
create or replace function public.guard_room_inventory_block_overlap() returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.rooms r where r.id=new.room_id and r.hotel_id=new.hotel_id for update;
 if not found then raise exception 'Room does not belong to this property' using errcode='23503';end if;
 if new.status='active' and exists(select 1 from public.bookings b where b.room_id=new.room_id and b.check_in<new.ends_at and b.check_out>new.starts_at and (b.status in ('confirmed','checked_in') or (b.status='hold' and b.hold_expires_at>now()))) then raise exception 'This room already has a booking or active hold in the selected time window' using errcode='23P01';end if;return new;
end $$;
drop trigger if exists room_inventory_blocks_overlap_guard on public.room_inventory_blocks;
create trigger room_inventory_blocks_overlap_guard before insert or update of room_id,hotel_id,starts_at,ends_at,status on public.room_inventory_blocks for each row execute function public.guard_room_inventory_block_overlap();
create or replace function public.guard_booking_against_inventory_blocks() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.status in ('hold','confirmed','checked_in') then perform 1 from public.rooms r where r.id=new.room_id and r.hotel_id=new.hotel_id for update;
 if exists(select 1 from public.room_inventory_blocks b where b.room_id=new.room_id and b.status='active' and b.starts_at<new.check_out and b.ends_at>new.check_in) then raise exception 'This room is blocked for maintenance or operations in the selected time window' using errcode='23P01';end if;end if;return new;
end $$;
drop trigger if exists bookings_inventory_block_guard on public.bookings;
create trigger bookings_inventory_block_guard before insert or update of room_id,hotel_id,check_in,check_out,status on public.bookings for each row execute function public.guard_booking_against_inventory_blocks();
create or replace function public.customer_search_available_rooms(p_city text,p_check_in timestamptz,p_duration_minutes integer)
returns table(hotel_id uuid,hotel_name text,city text,locality text,room_id uuid,room_category_id uuid,room_category_name text,max_guests integer,rate_plan_id uuid,rate_label text,duration_minutes integer,price_paise bigint)
language plpgsql security definer set search_path='' as $$
declare v_check_out timestamptz:=p_check_in+make_interval(mins=>p_duration_minutes);
begin
 if auth.uid() is null then raise exception 'Please sign in to search bookable rooms' using errcode='42501';end if;
 if nullif(trim(coalesce(p_city,'')),'') is null then raise exception 'Enter a destination';end if;
 if p_check_in is null or p_check_in<=now() then raise exception 'Choose a future check-in time';end if;
 if p_duration_minutes is null or p_duration_minutes<60 or p_duration_minutes>4320 then raise exception 'Stay duration must be between 1 and 72 hours';end if;
 update public.bookings b set status='expired',updated_at=now() where b.status='hold' and b.hold_expires_at is not null and b.hold_expires_at<=now();
 return query select h.id,h.name,h.city,h.locality,r.id,rc.id,rc.name,rc.max_guests,rp.id,rp.label,rp.duration_minutes,rp.price_paise from public.hotels h join public.rooms r on r.hotel_id=h.id join public.room_categories rc on rc.id=r.room_category_id and rc.hotel_id=h.id join public.rate_plans rp on rp.hotel_id=h.id and rp.room_category_id=rc.id
 where h.status='approved' and h.city ilike '%'||trim(p_city)||'%' and r.active and r.operational_status in ('ready','available') and rc.active and rp.active and rp.duration_minutes=p_duration_minutes
 and not exists(select 1 from public.bookings b where b.room_id=r.id and b.check_in<v_check_out and b.check_out>p_check_in and (b.status in ('confirmed','checked_in') or (b.status='hold' and b.hold_expires_at>now())))
 and not exists(select 1 from public.room_inventory_blocks ib where ib.room_id=r.id and ib.status='active' and ib.starts_at<v_check_out and ib.ends_at>p_check_in) order by rp.price_paise,h.name;
end $$;
revoke all on function public.customer_search_available_rooms(text,timestamptz,integer) from public,anon;
grant execute on function public.customer_search_available_rooms(text,timestamptz,integer) to anon,authenticated;
create or replace function public.partner_list_room_inventory_blocks(p_hotel_id uuid,p_from timestamptz,p_to timestamptz)
returns table(id uuid,room_id uuid,room_code text,starts_at timestamptz,ends_at timestamptz,reason text,status text,created_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not exists(select 1 from public.hotels h where h.id=p_hotel_id and (h.owner_user_id=auth.uid() or exists(select 1 from public.user_roles ur where ur.user_id=auth.uid() and ur.hotel_id=h.id and ur.role in ('hotel_owner','hotel_staff')))) then raise exception 'Partner access required' using errcode='42501';end if;
 if p_from is null or p_to is null or p_to<=p_from or p_to-p_from>interval '120 days' then raise exception 'Invalid availability window' using errcode='22023';end if;
 return query select b.id,b.room_id,r.room_code,b.starts_at,b.ends_at,b.reason,b.status,b.created_at from public.room_inventory_blocks b join public.rooms r on r.id=b.room_id where b.hotel_id=p_hotel_id and b.ends_at>p_from and b.starts_at<p_to order by b.starts_at;
end $$;
create or replace function public.partner_create_room_inventory_block(p_hotel_id uuid,p_room_id uuid,p_starts_at timestamptz,p_ends_at timestamptz,p_reason text)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid;
begin
 if auth.uid() is null or not exists(select 1 from public.hotels h where h.id=p_hotel_id and (h.owner_user_id=auth.uid() or exists(select 1 from public.user_roles ur where ur.user_id=auth.uid() and ur.hotel_id=h.id and ur.role in ('hotel_owner','hotel_staff')))) then raise exception 'Partner access required' using errcode='42501';end if;
 if p_starts_at is null or p_ends_at is null or p_starts_at<=now() or p_ends_at<=p_starts_at or p_ends_at-p_starts_at>interval '90 days' or length(btrim(coalesce(p_reason,'')))<3 then raise exception 'Enter a future time range (maximum 90 days) and a reason' using errcode='22023';end if;
 insert into public.room_inventory_blocks(hotel_id,room_id,starts_at,ends_at,reason,created_by) values(p_hotel_id,p_room_id,p_starts_at,p_ends_at,btrim(p_reason),auth.uid()) returning id into v_id;return v_id;
exception when exclusion_violation then raise exception 'This room already has an overlapping maintenance block';
end $$;
create or replace function public.partner_release_room_inventory_block(p_block_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_updated integer;
begin
 update public.room_inventory_blocks b set status='released',released_by=auth.uid(),released_at=now() where b.id=p_block_id and b.status='active' and exists(select 1 from public.hotels h where h.id=b.hotel_id and (h.owner_user_id=auth.uid() or exists(select 1 from public.user_roles ur where ur.user_id=auth.uid() and ur.hotel_id=h.id and ur.role in ('hotel_owner','hotel_staff'))));
 get diagnostics v_updated=row_count;if v_updated=0 then raise exception 'Active block not found or access denied' using errcode='42501';end if;return true;
end $$;
revoke all on function public.partner_list_room_inventory_blocks(uuid,timestamptz,timestamptz) from public,anon;
revoke all on function public.partner_create_room_inventory_block(uuid,uuid,timestamptz,timestamptz,text) from public,anon;
revoke all on function public.partner_release_room_inventory_block(uuid) from public,anon;
grant execute on function public.partner_list_room_inventory_blocks(uuid,timestamptz,timestamptz) to authenticated;
grant execute on function public.partner_create_room_inventory_block(uuid,uuid,timestamptz,timestamptz,text) to authenticated;
grant execute on function public.partner_release_room_inventory_block(uuid) to authenticated;