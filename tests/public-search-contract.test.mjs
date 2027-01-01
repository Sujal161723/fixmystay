import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const searchPage = await readFile(new URL("../app/search/page.tsx", import.meta.url), "utf8");
const authActions = await readFile(new URL("../app/actions/auth.ts", import.meta.url), "utf8");
const bookingActions = await readFile(new URL("../app/actions/booking.ts", import.meta.url), "utf8");
const migration = await readFile(
  new URL("../supabase/migrations/20270102001000_add_read_only_public_room_availability_search.sql", import.meta.url),
  "utf8",
);
const boundedMigration = await readFile(
  new URL("../supabase/migrations/20270101111500_bound_public_room_availability_search.sql", import.meta.url),
  "utf8",
);

test("public search uses the anonymous-safe availability RPC", () => {
  assert.match(searchPage, /rpc\(["']public_search_available_rooms["']/);
  assert.doesNotMatch(searchPage, /rpc\(["']customer_search_available_rooms["']/);
});

test("public availability search bounds destination input and returned rows", () => {
  assert.match(boundedMigration, /char_length\(v_city\)\s*<\s*2/i);
  assert.match(boundedMigration, /char_length\(v_city\)\s*>\s*80/i);
  assert.match(boundedMigration, /order by rp\.price_paise, h\.name\s+limit\s+100/i);
  assert.match(boundedMigration, /security definer/i);
  assert.match(boundedMigration, /set search_path\s*=\s*''/i);
  assert.match(boundedMigration, /grant execute[\s\S]*to anon, authenticated, service_role/i);
});

test("public availability RPC is read-only and exposes only approved available inventory", () => {
  assert.match(migration, /security definer/i);
  assert.match(migration, /set search_path\s*=\s*''/i);
  assert.match(migration, /grant execute[\s\S]*to anon, authenticated, service_role/i);
  assert.match(migration, /h\.status\s*=\s*'approved'/i);
  assert.match(migration, /r\.operational_status in \('ready', 'available'\)/i);
  assert.match(migration, /not exists\s*\([\s\S]*public\.bookings/i);
  assert.match(migration, /not exists\s*\([\s\S]*public\.room_inventory_blocks/i);
  assert.doesNotMatch(migration, /\b(insert|update|delete|truncate)\s+public\./i);
});


test("hotel application validates real mobile and PIN digit strings", () => {
  const slash = String.fromCharCode(92);
  assert.ok(authActions.includes("!/^[6-9]" + slash + "d{9}$/.test(phone)"));
  assert.ok(authActions.includes("!/^" + slash + "d{6}$/.test(pincode)"));
});


test("booking action accepts valid datetime-local date and time values", () => {
  const slash = String.fromCharCode(92);
  assert.ok(bookingActions.includes("/^(" + slash + "d{4})-(" + slash + "d{2})-(" + slash + "d{2})T(" + slash + "d{2}):(" + slash + "d{2})$/.exec(value)"));
});


test("customer search rejects impossible calendar dates before querying availability", () => {
  assert.match(searchPage, /getUTCFullYear\(\)\s*!==\s*year/);
  assert.match(searchPage, /getUTCMonth\(\)\s*!==\s*month\s*-\s*1/);
  assert.match(searchPage, /getUTCDate\(\)\s*!==\s*day/);
});
