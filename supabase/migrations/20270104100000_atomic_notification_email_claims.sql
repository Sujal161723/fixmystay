-- Atomically lease due notification emails so overlapping dispatch workers cannot send the same row.
create or replace function public.claim_notification_email_batch(p_limit integer default 50)
returns table(id uuid,notification_id uuid,user_id uuid,attempts integer)
language plpgsql
security definer
set search_path=''
as $$
begin
 if p_limit is null or p_limit<1 or p_limit>100 then
  raise exception 'Invalid email batch size' using errcode='22023';
 end if;

 -- Recover expired leases. Resend requests use the outbox UUID as an idempotency key,
 -- so a worker crash after provider acceptance can safely replay the same message.
 update public.notification_email_outbox
 set status='queued',
     next_attempt_at=now(),
     last_error='Recovered after stale processing lease',
     updated_at=now()
 where status='sending'
   and updated_at < now()-interval '15 minutes';

 return query
 with due as (
  select o.id
  from public.notification_email_outbox o
  where o.status='queued' and o.next_attempt_at<=now()
  order by o.created_at asc
  for update skip locked
  limit p_limit
 ), claimed as (
  update public.notification_email_outbox o
  set status='sending',attempts=o.attempts+1,updated_at=now()
  from due
  where o.id=due.id and o.status='queued'
  returning o.id,o.notification_id,o.user_id,o.attempts
 )
 select c.id,c.notification_id,c.user_id,c.attempts from claimed c;
end;
$$;
revoke all on function public.claim_notification_email_batch(integer) from public,anon,authenticated;
grant execute on function public.claim_notification_email_batch(integer) to service_role;
