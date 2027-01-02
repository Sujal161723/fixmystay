import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const page = await readFile(new URL("../app/admin/control-center/page.tsx", import.meta.url), "utf8");
const shell = await readFile(new URL("../components/admin/admin-workspace-shell.tsx", import.meta.url), "utf8");
const css = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");

test("super admin dashboard includes the requested hotel operations modules", () => {
  for (const label of ["Bookings", "Rooms & inventory", "Guests & customers", "Rates & occupancy", "Housekeeping", "Analytics & reports", "Reviews & feedback", "Payments & reconciliation", "GST & invoices"]) {
    assert.ok(shell.includes(label), "missing dashboard navigation: " + label);
  }
});

test("dashboard uses live Supabase records for bookings, room status and arrivals", () => {
  assert.match(page, /rpc\("admin_dashboard_metrics"/);
  assert.match(page, /room_total/);
  assert.match(page, /from\("bookings"\)/);
  assert.match(page, /room_ready/);
  assert.match(page, /room_occupied/);
  assert.match(page, /room_cleaning/);
  assert.match(page, /room_maintenance/);
  assert.match(page, /check_in/);
  assert.match(page, /occupancyRate/);
  assert.match(page, /departuresR/);
  assert.ok(page.includes("Arrivals & departures"));
  assert.match(page, /No fabricated bookings/);
});

test("dashboard has responsive dark sidebar and hotel operations cards", () => {
  assert.match(css, /\.admin-console-v2 \.admin-sidebar\{background:#111b2d/);
  assert.match(css, /\.admin-dashboard-grid/);
  assert.match(css, /\.admin-booking-table/);
  assert.match(css, /@media\(max-width:700px\)/);
});
