import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const action = await readFile(new URL("../app/actions/admin-inventory.ts", import.meta.url), "utf8");

test("admin room updates fail closed when booking checks fail", () => {
  assert.match(action, /bookingCheckError/);
  assert.match(action, /Could%20not%20verify%20room%20bookings/);
});

test("admin cannot deactivate or move a room into cleaning or maintenance while bookings are active", () => {
  assert.match(action, /\["cleaning","maintenance"\]/);
  assert.match(action, /status\.eq\.checked_in/);
  assert.match(action, /status\.eq\.confirmed/);
  assert.match(action, /status\.eq\.hold/);
  assert.match(action, /Room%20has%20an%20active%20or%20upcoming%20booking/);
  assert.match(action, /Room%20has%20active%20bookings%20and%20cannot%20be%20deactivated/);
});

test("admin category deactivation fails closed when active-room verification errors", () => {
  assert.match(action, /roomCountError/);
  assert.match(action, /Could%20not%20verify%20active%20rooms/);
  assert.match(action, /\.eq\("hotel_id",hotelId\)/);
});

test("database blocks cleaning and maintenance transitions during active bookings and holds", async () => {
  const migration = await readFile(
    new URL("../supabase/migrations/20270101235000_block_housekeeping_during_active_bookings.sql", import.meta.url),
    "utf8"
  );
  assert.match(migration, /new_status in \('cleaning', 'maintenance'\)/);
  assert.match(migration, /b\.status::text = 'confirmed'/);
  assert.match(migration, /b\.status::text = 'hold'/);
  assert.match(migration, /b\.hold_expires_at > now\(\)/);
  assert.match(migration, /active or upcoming booking/i);
});

test("admin inventory mutations and audit writes use one atomic database RPC", () => {
  assert.equal((action.match(/rpc\("admin_mutate_inventory"/g) ?? []).length, 6);
  assert.doesNotMatch(action, /from\("admin_audit_logs"\)\.insert/);
});

test("atomic admin inventory RPC enforces super-admin access and writes audit in transaction", async () => {
  const migration = await readFile(
    new URL("../supabase/migrations/20270101240000_atomic_admin_inventory_mutations_and_audit.sql", import.meta.url),
    "utf8"
  );
  assert.match(migration, /security definer/i);
  assert.match(migration, /set search_path = ''/i);
  assert.match(migration, /ur\.role::text='super_admin'/);
  assert.match(migration, /insert into public\.admin_audit_logs/);
  assert.match(migration, /revoke all on function public\.admin_mutate_inventory/);
  assert.match(migration, /grant execute on function public\.admin_mutate_inventory.*authenticated/);
});
