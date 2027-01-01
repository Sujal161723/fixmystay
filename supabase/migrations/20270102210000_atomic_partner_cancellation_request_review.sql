create or replace function public.partner_review_cancellation_request(
  p_request_id uuid,
  p_decision text,
  p_partner_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_request public.booking_cancellation_requests%rowtype;
  v_hotel public.hotels%rowtype;
  v_note text := nullif(left(trim(coalesce(p_partner_note, '')), 500), '');
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if p_decision not in ('under_review', 'rejected') then
    raise exception 'Invalid partner cancellation decision';
  end if;

  select * into v_request
  from public.booking_cancellation_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'Cancellation request not found';
  end if;

  select * into v_hotel
  from public.hotels
  where id = v_request.hotel_id;

  if not found or v_hotel.status::text <> 'approved' then
    raise exception 'Approved hotel not found';
  end if;

  if not (
    v_hotel.owner_user_id = v_user_id
    or exists (
      select 1 from public.user_roles ur
      where ur.user_id = v_user_id
        and ur.hotel_id = v_request.hotel_id
        and ur.role::text in ('hotel_owner', 'hotel_staff')
    )
  ) then
    raise exception 'Not authorized to review this request' using errcode = '42501';
  end if;

  if v_request.status not in ('requested', 'under_review') then
    raise exception 'Cancellation request is no longer open';
  end if;

  if p_decision = 'rejected' and exists (
    select 1 from public.refund_operations ro
    where ro.cancellation_request_id = v_request.id
  ) then
    raise exception 'Refund processing has already started; partner cannot reject this request';
  end if;

  update public.booking_cancellation_requests
  set status = p_decision,
      partner_note = v_note,
      reviewed_by = v_user_id,
      reviewed_at = now(),
      updated_at = now()
  where id = v_request.id;

  insert into public.booking_events(booking_id, event_type, event_note, actor_user_id)
  values (
    v_request.booking_id,
    case when p_decision = 'under_review' then 'cancellation_under_review' else 'cancellation_partner_rejected' end,
    case when p_decision = 'under_review'
      then 'Hotel partner acknowledged the cancellation request for review.'
      else 'Hotel partner rejected the cancellation request.' end
      || case when v_note is not null then ' Partner note: ' || v_note else '' end,
    v_user_id
  );
end;
$function$;

revoke all on function public.partner_review_cancellation_request(uuid, text, text) from public, anon;
grant execute on function public.partner_review_cancellation_request(uuid, text, text) to authenticated;
