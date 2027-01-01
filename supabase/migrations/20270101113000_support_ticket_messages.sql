create table if not exists public.support_ticket_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.support_tickets(id) on delete cascade,
  author_user_id uuid not null references auth.users(id),
  message_type text not null check (message_type in ('internal_note','customer_reply')),
  body text not null check (length(trim(body)) between 1 and 10000),
  created_at timestamptz not null default now()
);
create index if not exists support_ticket_messages_ticket_created_idx
on public.support_ticket_messages(ticket_id,created_at);
alter table public.support_ticket_messages enable row level security;
drop policy if exists "support staff read ticket messages" on public.support_ticket_messages;
create policy "support staff read ticket messages" on public.support_ticket_messages
for select to authenticated using (
 exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role::text in ('super_admin','support_agent'))
);
drop policy if exists "support staff add ticket messages" on public.support_ticket_messages;
create policy "support staff add ticket messages" on public.support_ticket_messages
for insert to authenticated with check (
 author_user_id=(select auth.uid())
 and exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role::text in ('super_admin','support_agent'))
);
grant select,insert on public.support_ticket_messages to authenticated;
