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
    assert.ok(realtime.includes(`"${table}"`));
    assert.ok(migration.includes(`'${table}'`));
  }
});

test("admin and partner hostnames map to their isolated portal route families", () => {
  assert.ok(middleware.includes('admin.fixmystay.in'));
  assert.ok(middleware.includes('partner.fixmystay.in'));
  assert.ok(middleware.includes('return "/admin/login";'));
  assert.ok(middleware.includes('return "/partner/login";'));
  assert.ok(middleware.includes("NextResponse.rewrite"));
  assert.ok(middleware.includes("Preserve refreshed Supabase auth cookies"));
});

test("admin and partner hostnames do not pass through the other portal route families", () => {
  assert.ok(middleware.includes("An admin origin must never expose customer or partner route families."));
  assert.ok(middleware.includes("A partner origin must never expose customer or admin route families."));
  assert.ok(middleware.includes('if (pathname === "/admin" || pathname.startsWith("/admin/")) return pathname;'));
  assert.ok(middleware.includes('if (pathname === "/partner" || pathname.startsWith("/partner/")) return pathname;'));
  assert.match(middleware, /if \(ADMIN_HOSTS\.has\(host\)\)[\s\S]*?return "\/admin\/login";[\s\S]*?if \(PARTNER_HOSTS\.has\(host\)\)/);
  assert.match(middleware, /if \(PARTNER_HOSTS\.has\(host\)\)[\s\S]*?return "\/partner\/login";[\s\S]*?return null/);
});

test("realtime publication migration is idempotent and documents RLS boundary", () => {
  assert.match(migration, /pg_publication_tables/);
  assert.match(migration, /if not exists/i);
  assert.match(migration, /SELECT RLS policy/);
  assert.doesNotMatch(migration, /disable row level security/i);
});
