alter table public.bookings
  add column if not exists passport_token_hash text,
  add column if not exists passport_token_expires_at timestamptz;
create unique index if not exists bookings_passport_token_hash_uidx on public.bookings(passport_token_hash) where passport_token_hash is not null;
create or replace function public.customer_issue_passport_token(p_booking_id uuid,p_token_hash text)
returns timestamptz language plpgsql security definer set search_path='' as $$
declare v_uid uuid:=auth.uid(); v_expiry timestamptz:=now()+interval '10 minutes';
begin
 if v_uid is null then raise exception 'Authentication required'; end if;
 if p_token_hash !~ '^[a-f0-9]{64}$' then raise exception 'Invalid token format'; end if;
 update public.bookings set passport_token_hash=p_token_hash,passport_token_expires_at=v_expiry,updated_at=now()
 where id=p_booking_id and customer_user_id=v_uid and status in ('confirmed','checked_in');
 if not found then raise exception 'Booking not eligible for a QR pass'; end if;
 return v_expiry;
end; $$;
create or replace function public.partner_lookup_passport_token(p_token_hash text)
returns table(booking_id uuid,booking_code text,guest_name text,guest_phone text,hotel_name text,room_code text,check_in timestamptz,check_out timestamptz,status text,expires_at timestamptz)
language plpgsql security definer set search_path='' as $$
declare v_uid uuid:=auth.uid();
begin
 if v_uid is null then raise exception 'Authentication required'; end if;
 return query select b.id,b.booking_code,b.guest_name,b.guest_phone,h.name,r.room_code,b.check_in,b.check_out,b.status::text,b.passport_token_expires_at
 from public.bookings b join public.hotels h on h.id=b.hotel_id join public.rooms r on r.id=b.room_id
 where b.passport_token_hash=p_token_hash and b.passport_token_expires_at>now()
 and b.status in ('confirmed','checked_in') and h.status='approved'
 and (h.owner_user_id=v_uid or exists(select 1 from public.user_roles ur where ur.user_id=v_uid and ur.hotel_id=h.id and ur.role in ('hotel_owner','hotel_staff')));
 if not found then raise exception 'QR pass is invalid, expired, or not assigned to your property'; end if;
end; $$;
revoke all on function public.customer_issue_passport_token(uuid,text) from public,anon;
revoke all on function public.partner_lookup_passport_token(text) from public,anon;
grant execute on function public.customer_issue_passport_token(uuid,text) to authenticated;
grant execute on function public.partner_lookup_passport_token(text) to authenticated;
