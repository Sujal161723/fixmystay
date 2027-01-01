create or replace function public.admin_retry_failed_notification_emails()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if auth.uid() is null or not exists (
    select 1 from public.user_roles r
    where r.user_id = auth.uid()
      and r.role = 'super_admin'
      and r.hotel_id is null
  ) then
    raise exception 'Super Admin access required' using errcode = '42501';
  end if;

  with retryable as (
    select id
    from public.notification_email_outbox
    where status = 'failed'
    order by updated_at asc
    limit 100
    for update skip locked
  )
  update public.notification_email_outbox q
  set status = 'queued',
      attempts = 0,
      next_attempt_at = now(),
      last_error = 'Manually requeued by Super Admin',
      updated_at = now()
  from retryable r
  where q.id = r.id;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.admin_retry_failed_notification_emails() from public, anon;
grant execute on function public.admin_retry_failed_notification_emails() to authenticated;
