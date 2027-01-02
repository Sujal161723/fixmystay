-- Harden customer-created support tickets against client-supplied staff workflow fields.
-- Also ensure any assigned_to value refers to a global support-agent role.

create or replace function public.guard_support_ticket_staff_updates()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_is_support_agent boolean;
  v_is_super_admin boolean;
begin
  select
    coalesce(bool_or(ur.role::text = 'support_agent'), false),
    coalesce(bool_or(ur.role::text = 'super_admin' and ur.hotel_id is null), false)
  into v_is_support_agent, v_is_super_admin
  from public.user_roles ur
  where ur.user_id = (select auth.uid());

  if tg_op = 'INSERT' then
    if new.created_by is null then
      new.created_by := (select auth.uid());
    elsif new.created_by <> (select auth.uid()) and not v_is_super_admin then
      raise exception 'Ticket creator must match the authenticated user' using errcode = '42501';
    end if;

    if not v_is_support_agent and not v_is_super_admin then
      if new.status is distinct from 'open'
        or new.priority is distinct from 'normal'
        or new.assigned_to is not null
        or new.resolution_note is not null
        or new.resolved_at is not null then
        raise exception 'Customers cannot set staff-only ticket workflow fields' using errcode = '42501';
      end if;
    end if;
  elsif v_is_support_agent and not v_is_super_admin then
    if new.id is distinct from old.id
      or new.ticket_code is distinct from old.ticket_code
      or new.customer_user_id is distinct from old.customer_user_id
      or new.hotel_id is distinct from old.hotel_id
      or new.booking_id is distinct from old.booking_id
      or new.category is distinct from old.category
      or new.subject is distinct from old.subject
      or new.description is distinct from old.description
      or new.created_at is distinct from old.created_at
      or new.created_by is distinct from old.created_by then
      raise exception 'Support agents cannot modify ticket identity or customer content' using errcode = '42501';
    end if;
  end if;

  if new.assigned_to is not null and not exists (
    select 1
    from public.user_roles ur
    where ur.user_id = new.assigned_to
      and ur.role::text = 'support_agent'
      and ur.hotel_id is null
  ) then
    raise exception 'Assigned user must be a global support agent' using errcode = '23514';
  end if;

  return new;
end;
$$;

