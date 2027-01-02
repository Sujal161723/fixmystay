-- Let Super Admin assign existing accounts by email without exposing auth.users.
create or replace function public.admin_assign_staff_role_by_email(
  p_email text,
  p_role public.app_role,
  p_city text default null
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if auth.uid() is null or not public.is_super_admin() then
    raise exception 'Super Admin access required' using errcode='42501';
  end if;
  if p_email is null or length(trim(p_email)) < 5 or position('@' in p_email) < 2 then
    raise exception 'Enter a valid account email';
  end if;
  select u.id into v_user_id
  from auth.users u
  where lower(u.email)=lower(trim(p_email))
    and u.email_confirmed_at is not null
  limit 1;
  if v_user_id is null then
    raise exception 'No email-verified FIXMYSTAY account found for this email';
  end if;
  perform public.admin_assign_staff_role(v_user_id,p_role,p_city);
end;
$$;
revoke all on function public.admin_assign_staff_role_by_email(text,public.app_role,text) from public,anon;
grant execute on function public.admin_assign_staff_role_by_email(text,public.app_role,text) to authenticated;
