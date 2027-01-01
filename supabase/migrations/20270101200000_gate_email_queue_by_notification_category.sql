create or replace function public.queue_notification_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email_enabled boolean := false;
  v_category_enabled boolean := false;
begin
  select
    p.email_enabled,
    case
      when new.notification_type = 'admin_announcement'
        then p.promotional_updates_enabled
      when new.notification_type like 'payment_%'
        or new.notification_type like 'refund_%'
        then p.payment_updates_enabled
      else p.booking_updates_enabled
    end
  into v_email_enabled, v_category_enabled
  from public.user_notification_preferences p
  where p.user_id = new.user_id;

  if coalesce(v_email_enabled, false) and coalesce(v_category_enabled, false) then
    insert into public.notification_email_outbox(notification_id, user_id)
    values (new.id, new.user_id)
    on conflict (notification_id) do nothing;
  end if;

  return new;
end;
$$;

revoke all on function public.queue_notification_email() from public, anon, authenticated;
