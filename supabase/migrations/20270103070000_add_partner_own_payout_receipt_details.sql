create or replace function public.partner_get_own_payout_receipt(p_payout_id uuid)
returns table(
 payout_id uuid,hotel_id uuid,hotel_name text,period_start date,period_end date,
 gross_booking_paise bigint,commission_paise bigint,tds_paise bigint,refund_paise bigint,
 adjustment_paise bigint,net_payable_paise bigint,payout_status text,utr_reference text,
 paid_at timestamptz,created_at timestamptz,transfer_provider text,provider_payout_id text,
 provider_status text,transfer_status text,transfer_utr text,transfer_processed_at timestamptz
)
language plpgsql security definer set search_path=''
as $$
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
 return query
 select p.id,p.hotel_id,h.name,p.period_start,p.period_end,p.gross_booking_paise,
 p.commission_paise,p.tds_paise,p.refund_paise,p.adjustment_paise,p.net_payable_paise,
 p.status,p.utr_reference,p.paid_at,p.created_at,
 coalesce(t.provider,'razorpayx'),t.provider_payout_id,t.provider_status,t.status,t.utr,t.processed_at
 from public.hotel_payouts p
 join public.hotels h on h.id=p.hotel_id
 left join lateral (
  select x.provider,x.provider_payout_id,x.provider_status,x.status,x.utr,x.processed_at
  from public.hotel_payout_transfer_operations x
  where x.payout_id=p.id order by x.created_at desc limit 1
 ) t on true
 where p.id=p_payout_id and private.is_hotel_partner(p.hotel_id)
 limit 1;
end $$;
revoke all on function public.partner_get_own_payout_receipt(uuid) from public,anon;
grant execute on function public.partner_get_own_payout_receipt(uuid) to authenticated;