create table if not exists public.user_notifications (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 booking_id uuid references public.bookings(id) on delete cascade,
 notification_type text not null,
 title text not null,
 body text not null,
 read_at timestamptz,
 created_at timestamptz not null default now()
);
create index if not exists user_notifications_user_created_idx on public.user_notifications(user_id,created_at desc);
alter table public.user_notifications enable row level security;
drop policy if exists "users read own notifications" on public.user_notifications;
create policy "users read own notifications" on public.user_notifications for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "users mark own notifications read" on public.user_notifications;
create policy "users mark own notifications read" on public.user_notifications for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.user_notifications from anon, public;
grant select, update on public.user_notifications to authenticated;
create or replace function public.notify_booking_event_participants()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_customer uuid; v_owner uuid; v_code text; v_hotel text; v_title text; v_body text;
begin
 select b.customer_user_id,b.booking_code,h.owner_user_id,h.name into v_customer,v_code,v_owner,v_hotel
 from public.bookings b join public.hotels h on h.id=b.hotel_id where b.id=new.booking_id;
 if not found then return new; end if;
 v_title := case new.event_type when 'booking_hold_created' then 'Booking hold created' when 'payment_captured' then 'Payment received' when 'booking_confirmed' then 'Booking confirmed' when 'booking_cancelled' then 'Booking cancelled' when 'checked_in' then 'Guest checked in' when 'checked_out' then 'Guest checked out' else 'Booking update' end;
 v_body := coalesce(nullif(new.event_note,''), 'Booking '||coalesce(v_code,'')||' has a new update.');
 if v_customer is not null then insert into public.user_notifications(user_id,booking_id,notification_type,title,body) values(v_customer,new.booking_id,new.event_type,v_title,v_body); end if;
 if v_owner is not null and v_owner is distinct from v_customer then insert into public.user_notifications(user_id,booking_id,notification_type,title,body) values(v_owner,new.booking_id,new.event_type,v_title||' · '||coalesce(v_hotel,'Property'),v_body); end if;
 return new;
end; $$;
revoke all on function public.notify_booking_event_participants() from public, anon, authenticated;
drop trigger if exists booking_event_create_user_notifications on public.booking_events;
create trigger booking_event_create_user_notifications after insert on public.booking_events for each row execute function public.notify_booking_event_participants();
