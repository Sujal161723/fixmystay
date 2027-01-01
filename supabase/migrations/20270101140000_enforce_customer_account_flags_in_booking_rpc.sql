-- Enforce customer account restrictions inside the booking RPC as well as in the web action.
create or replace function public.customer_create_booking_hold(
  p_hotel_id uuid,
  p_room_id uuid,
  p_rate_plan_id uuid,
  p_check_in timestamptz,
  p_guest_name text,
  p_guest_phone text
)
returns table(booking_id uuid, booking_code text, hold_expires_at timestamptz, total_amount_paise bigint)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_rate public.rate_plans%rowtype;
  v_room public.rooms%rowtype;
  v_hotel public.hotels%rowtype;
  v_booking_id uuid;
  v_code text;
  v_expiry timestamptz := now()+interval '10 minutes';
  v_check_out timestamptz;
begin
  if v_user_id is null then raise exception 'Please sign in before booking'; end if;
  if exists(select 1 from public.customer_account_flags f where f.user_id=v_user_id and f.blocked=true) then
    raise exception 'This customer account is restricted. Please contact FIXMYSTAY support' using errcode='42501';
  end if;
  if length(trim(coalesce(p_guest_name,'')))<2 then raise exception 'Enter the guest name'; end if;
  if trim(coalesce(p_guest_phone,'')) !~ '^[6-9][0-9]{9}$' then raise exception 'Enter a valid 10-digit mobile number'; end if;
  if p_check_in is null or p_check_in<=now() then raise exception 'Choose a future check-in time'; end if;
  update public.bookings b set status='expired',updated_at=now()
  where b.status='hold' and b.hold_expires_at is not null and b.hold_expires_at<=now();
  select * into v_hotel from public.hotels where id=p_hotel_id and status='approved';
  if not found then raise exception 'This property is not currently accepting bookings'; end if;
  select * into v_rate from public.rate_plans where id=p_rate_plan_id and hotel_id=p_hotel_id and active=true;
  if not found then raise exception 'Selected rate plan is no longer available'; end if;
  select * into v_room from public.rooms where id=p_room_id and hotel_id=p_hotel_id and room_category_id=v_rate.room_category_id and active=true and operational_status in ('ready','available');
  if not found then raise exception 'Selected room is no longer bookable'; end if;
  v_check_out:=p_check_in+pg_catalog.make_interval(mins=>v_rate.duration_minutes);
  v_booking_id:=pg_catalog.gen_random_uuid();
  v_code:='FMS-'||upper(substr(replace(pg_catalog.gen_random_uuid()::text,'-',''),1,10));
  insert into public.bookings(id,booking_code,customer_user_id,hotel_id,room_id,rate_plan_id,guest_name,guest_phone,check_in,check_out,status,hold_expires_at,total_amount_paise,currency)
  values(v_booking_id,v_code,v_user_id,p_hotel_id,p_room_id,p_rate_plan_id,trim(p_guest_name),trim(p_guest_phone),p_check_in,v_check_out,'hold',v_expiry,v_rate.price_paise,v_rate.currency);
  insert into public.booking_events(booking_id,event_type,event_note,actor_user_id)
  values(v_booking_id,'hold_created','A 10-minute booking hold was created. Payment is not yet confirmed.',v_user_id);
  return query select v_booking_id,v_code,v_expiry,v_rate.price_paise;
exception when exclusion_violation then
  raise exception 'This room was just reserved by someone else. Please search again.';
end;
$function$;
revoke all on function public.customer_create_booking_hold(uuid,uuid,uuid,timestamptz,text,text) from public, anon;
grant execute on function public.customer_create_booking_hold(uuid,uuid,uuid,timestamptz,text,text) to authenticated;
