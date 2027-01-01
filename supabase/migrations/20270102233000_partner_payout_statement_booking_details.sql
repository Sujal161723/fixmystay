create or replace function public.partner_list_own_payout_items(p_payout_ids uuid[])
returns table (
 payout_id uuid,
 booking_id uuid,
 booking_code text,
 check_in timestamptz,
 check_out timestamptz,
 gross_paise bigint,
 commission_paise bigint,
 tds_paise bigint,
 refund_paise bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v_user_id uuid:=auth.uid();
begin
 if v_user_id is null then
  raise exception 'Authentication required' using errcode='42501';
 end if;
 if p_payout_ids is null or cardinality(p_payout_ids)>100 then
  raise exception 'Invalid payout selection';
 end if;
 return query
 select i.payout_id,i.booking_id,b.booking_code,b.check_in,b.check_out,
  i.gross_paise,i.commission_paise,i.tds_paise,i.refund_paise
 from public.hotel_payout_items i
 join public.hotel_payouts p on p.id=i.payout_id
 join public.bookings b on b.id=i.booking_id
 join public.hotels h on h.id=p.hotel_id
 where i.payout_id=any(p_payout_ids)
  and (h.owner_user_id=v_user_id or exists(
   select 1 from public.user_roles ur
   where ur.user_id=v_user_id and ur.hotel_id=p.hotel_id
    and ur.role in ('hotel_owner','hotel_staff')
  ))
 order by p.period_start desc,b.check_in;
end;
$$;
revoke all on function public.partner_list_own_payout_items(uuid[]) from public,anon;
grant execute on function public.partner_list_own_payout_items(uuid[]) to authenticated;
