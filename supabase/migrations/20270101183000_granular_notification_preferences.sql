alter table public.user_notification_preferences
 add column if not exists booking_updates_enabled boolean not null default true,
 add column if not exists payment_updates_enabled boolean not null default true,
 add column if not exists promotional_updates_enabled boolean not null default true;

create or replace function public.notify_booking_event_participants()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_customer uuid; v_owner uuid; v_code text; v_hotel text; v_title text; v_body text; v_category text;
begin
 select b.customer_user_id,b.booking_code,h.owner_user_id,h.name into v_customer,v_code,v_owner,v_hotel
 from public.bookings b join public.hotels h on h.id=b.hotel_id where b.id=new.booking_id;
 if not found then return new; end if;
 v_category := case when new.event_type in ('payment_captured','payment_failed','refund_initiated','refund_processed','refund_required') then 'payment'
 else 'booking' end;
 v_title := case new.event_type when 'booking_hold_created' then 'Booking hold created' when 'payment_captured' then 'Payment received' when 'booking_confirmed' then 'Booking confirmed' when 'booking_cancelled' then 'Booking cancelled' when 'checked_in' then 'Guest checked in' when 'checked_out' then 'Guest checked out' else 'Booking update' end;
 v_body := coalesce(nullif(new.event_note,''), 'Booking '||coalesce(v_code,'')||' has a new update.');
 if v_customer is not null and coalesce((select p.in_app_enabled and case when v_category='payment' then p.payment_updates_enabled else p.booking_updates_enabled end from public.user_notification_preferences p where p.user_id=v_customer),true) then
  insert into public.user_notifications(user_id,booking_id,notification_type,title,body) values(v_customer,new.booking_id,new.event_type,v_title,v_body);
 end if;
 if v_owner is not null and v_owner is distinct from v_customer and coalesce((select p.in_app_enabled and case when v_category='payment' then p.payment_updates_enabled else p.booking_updates_enabled end from public.user_notification_preferences p where p.user_id=v_owner),true) then
  insert into public.user_notifications(user_id,booking_id,notification_type,title,body) values(v_owner,new.booking_id,new.event_type,v_title||' · '||coalesce(v_hotel,'Property'),v_body);
 end if;
 return new;
end; $$;
revoke all on function public.notify_booking_event_participants() from public, anon, authenticated;
