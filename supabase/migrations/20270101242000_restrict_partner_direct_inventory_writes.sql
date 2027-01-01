-- Prevent partner clients from bypassing audited inventory RPCs with direct table writes.
drop policy if exists "Partner owners manage room categories" on public.room_categories;
drop policy if exists "Partner owners manage physical rooms" on public.rooms;
drop policy if exists "Partner owners manage rate plans" on public.rate_plans;

-- Keep partner team SELECT policies intact. Super Admin policies remain intact.
-- Partner create operations use partner_create_inventory_item; housekeeping uses
-- partner_update_room_operational_status; future edits/deletes must use audited RPCs.
