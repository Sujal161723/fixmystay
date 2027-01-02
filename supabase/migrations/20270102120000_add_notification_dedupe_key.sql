-- Add an optional per-user idempotency key for system-generated notifications.
-- NULL remains allowed for existing notification flows; PostgreSQL permits multiple NULLs
-- in a unique index, so unrelated notifications are unaffected.
alter table public.user_notifications
  add column if not exists dedupe_key text;

create unique index if not exists user_notifications_user_dedupe_key
  on public.user_notifications (user_id, dedupe_key);
