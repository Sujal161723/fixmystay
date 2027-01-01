create table if not exists public.user_notification_preferences (
 user_id uuid primary key references auth.users(id) on delete cascade,
 in_app_enabled boolean not null default true,
 updated_at timestamptz not null default now()
);
alter table public.user_notification_preferences enable row level security;
drop policy if exists "users read own notification preferences" on public.user_notification_preferences;
create policy "users read own notification preferences" on public.user_notification_preferences for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "users update own notification preferences" on public.user_notification_preferences;
create policy "users update own notification preferences" on public.user_notification_preferences for insert to authenticated with check (user_id = (select auth.uid()));
create policy "users change own notification preferences" on public.user_notification_preferences for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.user_notification_preferences from anon, public;
grant select, insert, update on public.user_notification_preferences to authenticated;
create or replace function public.notify_booking_event_participants()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_customer uuid; v_owner uuid; v_code text; v_hotel text; v_title text; v_body text;
begin
 select b.customer_user_id,b.booking_code,h.owner_user_id,h.name into v_customer,v_code,v_owner,v_hotel
 from public.bookings b join public.hotels h on h.id=b.hotel_id where b.id=new.booking_id;
 if not found then return new; end if;
 v_title := case new.event_type when 'booking_hold_created' then 'Booking hold created' when 'payment_captured' then 'Payment received' when 'booking_confirmed' then 'Booking confirmed' when 'booking_cancelled' then 'Booking cancelled' when 'checked_in' then 'Guest checked in' when 'checked_out' then 'Guest checked out' else 'Booking update' end;
 v_body := coalesce(nullif(new.event_note,''), 'Booking '||coalesce(v_code,'')||' has a new update.');
 if v_customer is not null and coalesce((select p.in_app_enabled from public.user_notification_preferences p where p.user_id=v_customer),true) then
  insert into public.user_notifications(user_id,booking_id,notification_type,title,body) values(v_customer,new.booking_id,new.event_type,v_title,v_body);
 end if;
 if v_owner is not null and v_owner is distinct from v_customer and coalesce((select p.in_app_enabled from public.user_notification_preferences p where p.user_id=v_owner),true) then
  insert into public.user_notifications(user_id,booking_id,notification_type,title,body) values(v_owner,new.booking_id,new.event_type,v_title||' · '||coalesce(v_hotel,'Property'),v_body);
 end if;
 return new;
end; $$;
revoke all on function public.notify_booking_event_participants() from public, anon, authenticated;
