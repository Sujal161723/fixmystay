create or replace function public.customer_request_booking_cancellation(
  p_booking_id uuid,
  p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_booking public.bookings%rowtype;
  v_request_id uuid;
  v_reason text := trim(coalesce(p_reason, ''));
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if char_length(v_reason) < 5 or char_length(v_reason) > 500 then
    raise exception 'Cancellation reason must be between 5 and 500 characters';
  end if;

  select * into v_booking
  from public.bookings
  where id = p_booking_id
    and customer_user_id = v_user_id
  for update;

  if not found then
    raise exception 'Booking not found' using errcode = 'P0002';
  end if;

  if v_booking.status::text not in ('hold', 'confirmed') then
    raise exception 'This booking is not eligible for a cancellation request';
  end if;

  if exists (
    select 1 from public.booking_cancellation_requests r
    where r.booking_id = v_booking.id
      and r.status in ('requested', 'under_review', 'approved_pending_refund')
  ) then
    raise exception 'An active cancellation request already exists';
  end if;

  insert into public.booking_cancellation_requests(
    booking_id, customer_user_id, hotel_id, reason, status
  ) values (
    v_booking.id, v_user_id, v_booking.hotel_id, v_reason, 'requested'
  )
  returning id into v_request_id;

  insert into public.booking_events(booking_id, event_type, event_note, actor_user_id)
  values (
    v_booking.id,
    'cancellation_requested',
    'Customer submitted a cancellation request. Booking remains active pending review.',
    v_user_id
  );

  return v_request_id;
end;
$function$;

revoke all on function public.customer_request_booking_cancellation(uuid, text) from public, anon;
grant execute on function public.customer_request_booking_cancellation(uuid, text) to authenticated;
