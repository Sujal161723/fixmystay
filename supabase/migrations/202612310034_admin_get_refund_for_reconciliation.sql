create or replace function public.admin_get_refund_operation(p_refund_operation_id uuid)
returns table(id uuid, provider_refund_id text, provider_payment_id text, status text, amount_paise bigint)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.user_roles ur where ur.user_id=auth.uid() and ur.role='super_admin' and ur.hotel_id is null) then
    raise exception 'Super Admin access required';
  end if;
  return query select ro.id,ro.provider_refund_id,ro.provider_payment_id,ro.status,ro.amount_paise
  from public.refund_operations ro where ro.id=p_refund_operation_id;
end;
$$;
revoke all on function public.admin_get_refund_operation(uuid) from public,anon;
grant execute on function public.admin_get_refund_operation(uuid) to authenticated;
