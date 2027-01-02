-- Atomically mutate support tickets/messages and append their audit entries.
-- Any audit insert failure aborts the entire transaction.

create or replace function public.admin_update_support_ticket_with_audit(
  p_ticket_id uuid,
  p_status text,
  p_priority text,
  p_assigned_to uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_ticket_id uuid;
begin
  if v_actor is null or not exists (
    select 1 from public.user_roles ur
    where ur.user_id = v_actor
      and ur.role::text in ('super_admin','support_agent')
      and (ur.role::text <> 'super_admin' or ur.hotel_id is null)
  ) then
    raise exception 'Support access required' using errcode = '42501';
  end if;

  if p_status is null or p_priority is null
    or p_status not in ('open','in_progress','waiting_customer','resolved','closed')
    or p_priority not in ('low','normal','high','urgent') then
    raise exception 'Invalid support ticket workflow values' using errcode = '22023';
  end if;

  if p_assigned_to is not null and not exists (
    select 1 from public.user_roles ur
    where ur.user_id = p_assigned_to
      and ur.role::text = 'support_agent'
      and ur.hotel_id is null
  ) then
    raise exception 'Assigned user must be a global support agent' using errcode = '23514';
  end if;

  select t.id into v_ticket_id
  from public.support_tickets t
  where t.id = p_ticket_id
  for update;

  if v_ticket_id is null then
    raise exception 'Ticket not found' using errcode = 'P0002';
  end if;

  update public.support_tickets
  set status = p_status,
      priority = p_priority,
      assigned_to = p_assigned_to,
      resolved_at = case when p_status in ('resolved','closed') then coalesce(resolved_at, now()) else null end,
      updated_at = now()
  where id = p_ticket_id;

  insert into public.admin_audit_logs(actor_user_id, action, entity_type, entity_id, details)
  values (
    v_actor,
    'support_ticket_updated',
    'support_ticket',
    p_ticket_id,
    jsonb_build_object('status',p_status,'priority',p_priority,'assigned_to',p_assigned_to)
  );

  return v_ticket_id;
end;
$$;

create or replace function public.admin_add_support_ticket_message_with_audit(
  p_ticket_id uuid,
  p_message_type text,
  p_body text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_message_id uuid;
begin
  if v_actor is null or not exists (
    select 1 from public.user_roles ur
    where ur.user_id = v_actor
      and ur.role::text in ('super_admin','support_agent')
      and (ur.role::text <> 'super_admin' or ur.hotel_id is null)
  ) then
    raise exception 'Support access required' using errcode = '42501';
  end if;

  if p_message_type not in ('internal_note','staff_reply')
    or length(trim(coalesce(p_body,''))) not between 1 and 10000 then
    raise exception 'Invalid support message' using errcode = '22023';
  end if;

  perform 1 from public.support_tickets t
  where t.id = p_ticket_id
  for update;

  if not found then
    raise exception 'Ticket not found' using errcode = 'P0002';
  end if;

  insert into public.support_ticket_messages(ticket_id,author_user_id,message_type,body)
  values (p_ticket_id,v_actor,p_message_type,trim(p_body))
  returning id into v_message_id;

  insert into public.admin_audit_logs(actor_user_id, action, entity_type, entity_id, details)
  values (
    v_actor,
    case when p_message_type = 'internal_note'
      then 'support_internal_note_added'
      else 'support_staff_reply_recorded' end,
    'support_ticket',
    p_ticket_id,
    jsonb_build_object('message_type',p_message_type,'message_id',v_message_id)
  );

  return v_message_id;
end;
$$;


-- Force staff mutations through the audited RPCs. Direct table writes would
-- otherwise remain an unaudited bypass even though the application uses RPCs.
drop policy if exists "support agents update tickets" on public.support_tickets;
drop policy if exists "super admins manage tickets" on public.support_tickets;
create policy "super admins read all support tickets"
  on public.support_tickets
  for select
  to authenticated
  using (
    exists (
      select 1 from public.user_roles ur
      where ur.user_id = (select auth.uid())
        and ur.role::text = 'super_admin'
        and ur.hotel_id is null
    )
  );

drop policy if exists "support staff add ticket messages" on public.support_ticket_messages;

alter function public.admin_update_support_ticket_with_audit(uuid,text,text,uuid) owner to postgres;
alter function public.admin_add_support_ticket_message_with_audit(uuid,text,text) owner to postgres;

revoke all on function public.admin_update_support_ticket_with_audit(uuid,text,text,uuid) from public, anon;
revoke all on function public.admin_add_support_ticket_message_with_audit(uuid,text,text) from public, anon;
grant execute on function public.admin_update_support_ticket_with_audit(uuid,text,text,uuid) to authenticated;
grant execute on function public.admin_add_support_ticket_message_with_audit(uuid,text,text) to authenticated;
