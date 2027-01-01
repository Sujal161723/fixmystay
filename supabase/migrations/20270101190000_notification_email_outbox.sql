alter table public.user_notification_preferences
 add column if not exists email_enabled boolean not null default false;

create table if not exists public.notification_email_outbox (
 id uuid primary key default gen_random_uuid(),
 notification_id uuid not null unique references public.user_notifications(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 status text not null default 'queued' check(status in ('queued','sending','sent','failed','skipped')),
 attempts integer not null default 0,
 provider_message_id text,
 last_error text,
 next_attempt_at timestamptz not null default now(),
 sent_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists notification_email_outbox_due_idx on public.notification_email_outbox(status,next_attempt_at,created_at);
alter table public.notification_email_outbox enable row level security;
revoke all on public.notification_email_outbox from anon,authenticated,public;

create or replace function public.queue_notification_email()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_email_enabled boolean;
begin
 select p.email_enabled into v_email_enabled from public.user_notification_preferences p where p.user_id=new.user_id;
 if coalesce(v_email_enabled,false) then
  insert into public.notification_email_outbox(notification_id,user_id)
  values(new.id,new.user_id) on conflict(notification_id) do nothing;
 end if;
 return new;
end; $$;
revoke all on function public.queue_notification_email() from public,anon,authenticated;
drop trigger if exists user_notification_queue_email on public.user_notifications;
create trigger user_notification_queue_email after insert on public.user_notifications for each row execute function public.queue_notification_email();
