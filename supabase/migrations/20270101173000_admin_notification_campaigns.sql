create table if not exists public.admin_notification_campaigns (
 id uuid primary key default gen_random_uuid(),
 title text not null,
 body text not null,
 audience text not null check (audience in ('customers','partners','all')),
 sent_count integer not null default 0,
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now()
);
alter table public.admin_notification_campaigns enable row level security;
drop policy if exists "super admins manage notification campaigns" on public.admin_notification_campaigns;
create policy "super admins manage notification campaigns" on public.admin_notification_campaigns for all to authenticated
 using (exists(select 1 from public.user_roles r where r.user_id=(select auth.uid()) and r.role='super_admin' and r.hotel_id is null))
 with check (exists(select 1 from public.user_roles r where r.user_id=(select auth.uid()) and r.role='super_admin' and r.hotel_id is null));
revoke all on public.admin_notification_campaigns from anon, public;
grant select, insert on public.admin_notification_campaigns to authenticated;
