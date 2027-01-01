create policy "Customers can create own support tickets"
on public.support_tickets for insert to authenticated
with check (customer_user_id = (select auth.uid()));

create policy "Customers can view own support tickets"
on public.support_tickets for select to authenticated
using (customer_user_id = (select auth.uid()));

create policy "Customers can view public replies on own tickets"
on public.support_ticket_messages for select to authenticated
using (
  message_type = 'customer_reply'
  and exists (
    select 1 from public.support_tickets t
    where t.id = ticket_id and t.customer_user_id = (select auth.uid())
  )
);

create policy "Customers can add replies to own tickets"
on public.support_ticket_messages for insert to authenticated
with check (
  author_user_id = (select auth.uid())
  and message_type = 'customer_reply'
  and exists (
    select 1 from public.support_tickets t
    where t.id = ticket_id and t.customer_user_id = (select auth.uid())
      and t.status not in ('resolved','closed')
  )
);
