-- Public/anonymous sessions must not be able to invoke administrative SECURITY DEFINER RPCs.
-- is_super_admin is only needed by authenticated RLS policies and server-side admin checks.
revoke all on function public.is_super_admin() from public, anon;
grant execute on function public.is_super_admin() to authenticated;

-- The function has its own Super Admin guard, but do not expose its entry point to anon.
revoke all on function public.admin_transfer_hotel_owner(uuid, text) from public, anon;
grant execute on function public.admin_transfer_hotel_owner(uuid, text) to authenticated, service_role;
