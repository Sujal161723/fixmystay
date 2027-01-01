-- Extend live refresh to customer support and partner finance records.
-- Realtime still applies each table's SELECT RLS policy for every subscriber.
do $$
declare
  v_table text;
begin
  foreach v_table in array array[
    'support_tickets',
    'support_ticket_messages',
    'hotel_payouts',
    'partner_commission_invoices',
    'partner_commission_credit_notes'
  ] loop
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = v_table
    ) then
      execute format('alter publication supabase_realtime add table public.%I', v_table);
    end if;
  end loop;
end;
$$;
