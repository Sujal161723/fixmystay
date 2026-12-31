-- Secure single-owner Super Admin bootstrap for FIXMYSTAY.
alter table public.user_roles drop constraint user_roles_pkey;
alter table public.user_roles alter column hotel_id drop not null;
alter table public.user_roles add column id uuid not null default gen_random_uuid();
alter table public.user_roles add constraint user_roles_pkey primary key (id);
create unique index user_roles_scope_unique on public.user_roles (user_id, role, hotel_id) nulls not distinct;
create unique index user_roles_single_super_admin on public.user_roles (role) where role = 'super_admin';

create or replace function public.is_super_admin()
returns boolean language sql stable security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.user_roles
    where user_id = (select auth.uid())
      and role = 'super_admin'::public.app_role
      and hotel_id is null
  );
$$;
revoke all on function public.is_super_admin() from public;
grant execute on function public.is_super_admin() to authenticated;

create policy "Super admin can manage hotels"
on public.hotels for all to authenticated
using (public.is_super_admin()) with check (public.is_super_admin());
create policy "Super admin can view all user roles"
on public.user_roles for select to authenticated
using (public.is_super_admin());

create table public.admin_audit_logs (
  id bigint generated always as identity primary key,
  actor_user_id uuid not null references auth.users(id),
  action text not null,
  entity_type text not null,
  entity_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.admin_audit_logs enable row level security;
create policy "Super admin can view audit logs"
on public.admin_audit_logs for select to authenticated
using (public.is_super_admin());
create policy "Super admin can write audit logs"
on public.admin_audit_logs for insert to authenticated
with check (public.is_super_admin() and actor_user_id = (select auth.uid()));

-- Bootstrap exactly one verified owner account. The partial unique index prevents any second Super Admin.
do $$
begin
  if exists (select 1 from public.user_roles where role = 'super_admin'::public.app_role) then
    raise exception 'A Super Admin already exists; refusing to create another.';
  end if;
  if not exists (select 1 from auth.users where id = '8832ed28-73de-487d-ac9b-b118d326d78d'::uuid and email_confirmed_at is not null and deleted_at is null) then
    raise exception 'Confirmed verified Super Admin account was not found.';
  end if;
  insert into public.user_roles (user_id, role, hotel_id)
  values ('8832ed28-73de-487d-ac9b-b118d326d78d'::uuid, 'super_admin'::public.app_role, null);
end $$;
