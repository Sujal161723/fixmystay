-- Audited partner check-in/check-out lifecycle. Status changes are transactional RPCs.
alter table public.bookings
  add column if not exists guest_id_verified_at timestamptz,
  add column if not exists guest_id_verified_by uuid references auth.users(id),
  add column if not exists checked_in_at timestamptz,
  add column if not exists checked_out_at timestamptz;

create or replace function public.partner_check_in_booking(p_booking_id uuid,p_identity_verified boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_user_id uuid := auth.uid(); v_booking public.bookings%rowtype;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if p_identity_verified is distinct from true then raise exception 'Guest identity must be verified before check-in'; end if;
  select b.* into v_booking from public.bookings b where b.id=p_booking_id for update;
  if not found then raise exception 'Booking not found'; end if;
  if not exists(select 1 from public.hotels h where h.id=v_booking.hotel_id and h.status='approved'
    and (h.owner_user_id=v_user_id or exists(select 1 from public.user_roles ur where ur.user_id=v_user_id and ur.hotel_id=h.id and ur.role in ('hotel_owner','hotel_staff'))))
    then raise exception 'Not authorized for this property'; end if;
  if v_booking.status <> 'confirmed' then raise exception 'Only confirmed bookings can be checked in'; end if;
  update public.bookings set status='checked_in',guest_id_verified_at=now(),guest_id_verified_by=v_user_id,checked_in_at=now(),updated_at=now() where id=p_booking_id;
  insert into public.booking_events(booking_id,event_type,event_note,actor_user_id)
  values(p_booking_id,'checked_in','Guest identity physically checked by authorized hotel staff.',v_user_id);
end; $$;

create or replace function public.partner_check_out_booking(p_booking_id uuid,p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_user_id uuid := auth.uid(); v_booking public.bookings%rowtype; v_note text := nullif(left(trim(coalesce(p_note,'')),300),'');
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  select b.* into v_booking from public.bookings b where b.id=p_booking_id for update;
  if not found then raise exception 'Booking not found'; end if;
  if not exists(select 1 from public.hotels h where h.id=v_booking.hotel_id and h.status='approved'
    and (h.owner_user_id=v_user_id or exists(select 1 from public.user_roles ur where ur.user_id=v_user_id and ur.hotel_id=h.id and ur.role in ('hotel_owner','hotel_staff'))))
    then raise exception 'Not authorized for this property'; end if;
  if v_booking.status <> 'checked_in' then raise exception 'Only checked-in bookings can be checked out'; end if;
  update public.bookings set status='checked_out',checked_out_at=now(),updated_at=now() where id=p_booking_id;
  insert into public.booking_events(booking_id,event_type,event_note,actor_user_id)
  values(p_booking_id,'checked_out',coalesce(v_note,'Guest checked out; room sent to housekeeping workflow.'),v_user_id);
end; $$;

revoke all on function public.partner_check_in_booking(uuid,boolean) from public,anon;
revoke all on function public.partner_check_out_booking(uuid,text) from public,anon;
grant execute on function public.partner_check_in_booking(uuid,boolean) to authenticated;
grant execute on function public.partner_check_out_booking(uuid,text) to authenticated;
