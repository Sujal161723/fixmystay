import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const shell = await readFile(new URL("../components/partner/partner-workspace-shell.tsx", import.meta.url), "utf8");
const dashboard = await readFile(new URL("../app/partner/dashboard/page.tsx", import.meta.url), "utf8");
const notifications = await readFile(new URL("../app/partner/notifications/page.tsx", import.meta.url), "utf8");
const css = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");

test("partner workspace has property-scoped navigation and context", () => {
  for (const route of ["/partner/dashboard", "/partner/bookings", "/partner/calendar", "/partner/cancellations", "/partner/reports", "/partner/payouts", "/partner/kyc", "/partner/tax-profile", "/partner/notifications"]) assert.ok(shell.includes(route));
  assert.match(shell, /hotelName/);
  assert.match(shell, /hotelStatus/);
  assert.match(shell, /Property-scoped access/);
  assert.match(shell, /signOut/);
  assert.doesNotMatch(shell, /\/admin\//);
});

test("partner dashboard uses shared workspace and retains property operations", () => {
  assert.ok(dashboard.includes('PartnerWorkspaceShell active="/partner/dashboard"'));
  for (const action of ["updatePartnerProperty", "updatePartnerAmenities", "uploadPartnerHotelPhoto", "createPhysicalRoom", "createRatePlan", "createRoomCategory", "updateRoomOperationalStatus", "checkInBooking", "checkOutBooking", "reviewCancellationRequest"]) assert.ok(dashboard.includes(action));
  assert.match(dashboard, /from\("bookings"\)/);
  assert.match(dashboard, /from\("rooms"\)/);
  assert.match(dashboard, /from\("rate_plans"\)/);
});

test("partner notifications use the shared property workspace and retain read actions", () => {
  assert.ok(notifications.includes('PartnerWorkspaceShell active="/partner/notifications"'));
  assert.match(notifications, /markNotificationsRead/);
  assert.match(notifications, /from\("user_notifications"\)/);
  assert.match(notifications, /hotelName=\{hotel\.name\}/);
});

test("partner workspace property context has responsive styling", () => {
  assert.match(css, /partner-sidebar-property/);
  assert.match(css, /partner-topbar-title/);
});
