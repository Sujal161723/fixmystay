import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const realtime = await readFile(new URL("../app/components/realtime-refresh.tsx", import.meta.url), "utf8");
const migration = await readFile(new URL("../supabase/migrations/20270104040000_enable_scoped_realtime_for_support_and_finance.sql", import.meta.url), "utf8");
const rootLayout = await readFile(new URL("../app/layout.tsx", import.meta.url), "utf8");
const middleware = await readFile(new URL("../middleware.ts", import.meta.url), "utf8");

test("customer, admin and partner layouts mount one shared realtime refresh client", () => {
  assert.match(rootLayout, /<RealtimeRefresh\s*\/>/);
  assert.match(realtime, /createBrowserClient/);
  assert.match(realtime, /router\.refresh\(\)/);
});

test("live refresh subscribes to support and partner finance records", () => {
  for (const table of ["support_tickets", "support_ticket_messages", "hotel_payouts", "partner_commission_invoices", "partner_commission_credit_notes"]) {
    assert.match(realtime, new RegExp(`"${table}"`));
    assert.match(migration, new RegExp(`'${table}'`));
  }
});

test("admin and partner hostnames map to their isolated portal route families", () => {\n  assert.match(middleware, /admin\\.fixmystay\\.in/);\n  assert.match(middleware, /partner\\.fixmystay\\.in/);\n  assert.match(middleware, /return \\"\\/admin\\/login\\"/);\n  assert.match(middleware, /return \\"\\/partner\\/login\\"/);\n  assert.match(middleware, /NextResponse\\.rewrite/);\n  assert.match(middleware, /Preserve refreshed Supabase auth cookies/);\n});\n\ntest("realtime publication migration is idempotent and documents RLS boundary", () => {
  assert.match(migration, /pg_publication_tables/);
  assert.match(migration, /if not exists/i);
  assert.match(migration, /SELECT RLS policy/);
  assert.doesNotMatch(migration, /disable row level security/i);
});
