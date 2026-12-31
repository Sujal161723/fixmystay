-- Realtime feeds for customer inventory, partner operations and admin moderation.
-- Supabase Realtime still applies each subscriber's table privileges and RLS policies.
do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'hotels',
    'room_categories',
    'rooms',
    'rate_plans',
    'bookings',
    'booking_events'
  ]
  loop
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = table_name
    ) then
      execute format('alter publication supabase_realtime add table public.%I', table_name);
    end if;
  end loop;
end $$;
