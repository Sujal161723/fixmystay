-- Support agents may manage existing tickets but cannot create tickets
-- against arbitrary customer identities through direct table INSERT.
-- Customer self-service and Super Admin ticket creation remain available.
-- A verified staff-on-behalf workflow must be introduced through a dedicated
-- audited RPC before support-agent ticket creation is re-enabled.

drop policy if exists "support agents create tickets"
  on public.support_tickets;

