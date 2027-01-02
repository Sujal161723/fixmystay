-- Restrict support-agent ticket updates to workflow fields and retain staff actor attribution.
-- Super Admin policies and customer-owned ticket policies remain unchanged.

alter table public.support_tickets
  add column if not exists created_by uuid references auth.users(id) on delete set null;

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
    return new;
  end if;

  if v_is_support_agent and not v_is_super_admin then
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

  return new;
end;
$$;

drop trigger if exists guard_support_ticket_staff_updates_trigger
  on public.support_tickets;

create trigger guard_support_ticket_staff_updates_trigger
before insert or update on public.support_tickets
for each row execute function public.guard_support_ticket_staff_updates();

comment on column public.support_tickets.created_by is
  'Authenticated actor that created the ticket; records staff-created tickets on behalf of customers.';
