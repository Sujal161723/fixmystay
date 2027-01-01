alter table public.admin_notification_campaigns
 add column if not exists status text not null default 'sent' check(status in ('sending','sent','partial','failed')),
 add column if not exists failed_count integer not null default 0;
alter table public.user_notifications
 add column if not exists campaign_id uuid references public.admin_notification_campaigns(id) on delete set null;
create index if not exists user_notifications_campaign_idx on public.user_notifications(campaign_id);
