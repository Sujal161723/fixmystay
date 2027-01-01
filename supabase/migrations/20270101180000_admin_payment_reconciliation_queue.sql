create or replace function public.admin_list_payment_reconciliation_queue()
returns table(
 payment_attempt_id uuid,booking_id uuid,booking_code text,hotel_id uuid,hotel_name text,guest_name text,
 booking_status text,payment_status text,amount_paise bigint,provider_order_id text,provider_payment_id text,
 created_at timestamptz,captured_at timestamptz,hold_expires_at timestamptz,issue_type text
)
language plpgsql stable security definer set search_path=''
as $$
begin
 if auth.uid() is null or not exists(select 1 from public.user_roles ur where ur.user_id=auth.uid() and ur.role='super_admin' and ur.hotel_id is null) then raise exception 'Super Admin access required' using errcode='42501';end if;
 return query select pa.id,b.id,b.booking_code,h.id,h.name,b.guest_name,b.status::text,pa.status,pa.amount_paise,pa.provider_order_id,pa.provider_payment_id,pa.created_at,pa.captured_at,b.hold_expires_at,
 case when pa.status='refund_required' then 'late_capture_refund_required' when pa.status='captured' and b.status<>'confirmed' then 'captured_booking_not_confirmed' when pa.status='created' and b.status in ('expired','cancelled','refunded') then 'unresolved_order_on_closed_booking' else 'review' end
 from public.payment_attempts pa join public.bookings b on b.id=pa.booking_id join public.hotels h on h.id=b.hotel_id
 where pa.status='refund_required' or (pa.status='captured' and b.status<>'confirmed') or (pa.status='created' and b.status in ('expired','cancelled','refunded'))
 order by coalesce(pa.captured_at,pa.updated_at,pa.created_at) desc;
end $$;
revoke all on function public.admin_list_payment_reconciliation_queue() from public,anon;
grant execute on function public.admin_list_payment_reconciliation_queue() to authenticated;