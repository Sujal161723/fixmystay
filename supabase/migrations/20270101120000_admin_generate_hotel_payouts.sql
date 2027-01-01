create or replace function public.admin_generate_hotel_payouts(p_period_start date,p_period_end date)
returns integer language plpgsql security definer set search_path=''
as $$
declare
 v_user_id uuid:=auth.uid(); v_count integer:=0; v_hotel record; v_payout_id uuid; v_commission_bps integer;
begin
 if v_user_id is null or not public.is_super_admin() then raise exception 'Super Admin access required' using errcode='42501'; end if;
 if p_period_start is null or p_period_end is null or p_period_end<p_period_start or p_period_end-p_period_start>93 then
  raise exception 'Select a valid payout period of 1 to 94 days';
 end if;
 for v_hotel in
  select h.id as hotel_id,coalesce(sum(pa.amount_paise),0)::bigint as gross_paise,
   coalesce(sum(case when pa.status='refunded' then pa.amount_paise else 0 end),0)::bigint as refund_paise
  from public.payment_attempts pa join public.bookings b on b.id=pa.booking_id join public.hotels h on h.id=b.hotel_id
  where pa.status in ('captured','refunded') and pa.captured_at>=p_period_start::timestamptz
   and pa.captured_at<(p_period_end+1)::timestamptz group by h.id
 loop
  select ht.commission_bps into v_commission_bps from public.hotel_commercial_terms ht
  where ht.hotel_id=v_hotel.hotel_id and ht.plan_type='commission' and ht.effective_from<=p_period_end
   and (ht.effective_until is null or ht.effective_until>=p_period_start)
  order by ht.effective_from desc limit 1;
  v_commission_bps:=coalesce(v_commission_bps,1200);
  insert into public.hotel_payouts(hotel_id,period_start,period_end,gross_booking_paise,commission_paise,tds_paise,refund_paise,status,created_by,notes)
  values(v_hotel.hotel_id,p_period_start,p_period_end,v_hotel.gross_paise,(v_hotel.gross_paise*v_commission_bps/10000)::bigint,0,v_hotel.refund_paise,'draft',v_user_id,'Generated from captured Razorpay payments; TDS and manual adjustments require finance review.')
  on conflict(hotel_id,period_start,period_end) do nothing returning id into v_payout_id;
  if v_payout_id is not null then
   insert into public.hotel_payout_items(payout_id,booking_id,gross_paise,commission_paise,tds_paise,refund_paise)
   select v_payout_id,b.id,pa.amount_paise,(pa.amount_paise*v_commission_bps/10000)::bigint,0,
    case when pa.status='refunded' then pa.amount_paise else 0 end
   from public.payment_attempts pa join public.bookings b on b.id=pa.booking_id
   where b.hotel_id=v_hotel.hotel_id and pa.status in ('captured','refunded')
    and pa.captured_at>=p_period_start::timestamptz and pa.captured_at<(p_period_end+1)::timestamptz
   on conflict(payout_id,booking_id) do nothing;
   v_count:=v_count+1;
   insert into public.admin_audit_logs(actor_user_id,action,entity_type,entity_id,details)
   values(v_user_id,'hotel_payout_draft_generated','hotel_payout',v_payout_id,
    jsonb_build_object('hotel_id',v_hotel.hotel_id,'period_start',p_period_start,'period_end',p_period_end));
  end if;
 end loop;
 return v_count;
end;
$$;
revoke all on function public.admin_generate_hotel_payouts(date,date) from public,anon;
grant execute on function public.admin_generate_hotel_payouts(date,date) to authenticated;
