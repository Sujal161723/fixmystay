alter table public.support_ticket_messages
  drop constraint if exists support_ticket_messages_message_type_check;

alter table public.support_ticket_messages
  add constraint support_ticket_messages_message_type_check
  check (message_type = any (array['internal_note'::text, 'customer_reply'::text, 'staff_reply'::text]));

drop policy if exists "Customers can view public replies on own tickets"
  on public.support_ticket_messages;

create policy "Customers can view public replies on own tickets"
on public.support_ticket_messages for select to authenticated
using (
  message_type in ('customer_reply', 'staff_reply')
  and exists (
    select 1 from public.support_tickets t
    where t.id = ticket_id and t.customer_user_id = (select auth.uid())
  )
);
