import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const shell = await readFile(new URL("../components/admin/admin-workspace-shell.tsx", import.meta.url), "utf8");
const hotels = await readFile(new URL("../app/admin/hotels/page.tsx", import.meta.url), "utf8");
const bookings = await readFile(new URL("../app/admin/bookings/page.tsx", import.meta.url), "utf8");
const finance = await readFile(new URL("../app/admin/finance/page.tsx", import.meta.url), "utf8");
const customers = await readFile(new URL("../app/admin/customers/page.tsx", import.meta.url), "utf8");
const support = await readFile(new URL("../app/admin/support/page.tsx", import.meta.url), "utf8");
const cancellations = await readFile(new URL("../app/admin/cancellations/page.tsx", import.meta.url), "utf8");
const reviews = await readFile(new URL("../app/admin/reviews/page.tsx", import.meta.url), "utf8");
const staff = await readFile(new URL("../app/admin/staff/page.tsx", import.meta.url), "utf8");
const gst = await readFile(new URL("../app/admin/gst-reconciliation/page.tsx", import.meta.url), "utf8");
const taxCompliance = await readFile(new URL("../app/admin/tax-compliance/page.tsx", import.meta.url), "utf8");
const taxInvoice = await readFile(new URL("../app/admin/tax-invoice-settings/page.tsx", import.meta.url), "utf8");
const partnerTax = await readFile(new URL("../app/admin/partner-tax/page.tsx", import.meta.url), "utf8");
const notifications = await readFile(new URL("../app/admin/notifications/page.tsx", import.meta.url), "utf8");
const settings = await readFile(new URL("../app/admin/settings/page.tsx", import.meta.url), "utf8");
const css = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");

test("shared admin workspace provides navigation, search, notifications and sign out", () => {
  for (const route of ["/admin/control-center", "/admin/hotels", "/admin/bookings", "/admin/finance", "/admin/support", "/admin/staff"]) assert.ok(shell.includes(route));
  assert.match(shell, /admin-global-search/);
  assert.match(shell, /signOut/);
  assert.match(shell, /aria-label="Notifications"/);
});

test("hotel directory remains Super Admin protected and uses live hotel records", () => {
  assert.match(hotels, /\.eq\("role", "super_admin"\)/);
  assert.match(hotels, /from\("hotels"\)/);
  assert.match(hotels, /AdminWorkspaceShell active="\/admin\/hotels"/);
  assert.match(hotels, /No properties match these filters/);
});

test("booking operations uses the shared shell and retains booking actions", () => {
  assert.ok(bookings.includes('AdminWorkspaceShell active="/admin/bookings"'));
  assert.match(bookings, /adminReassignBookingRoom/);
  assert.match(bookings, /approveCancellationAndIssueRefund/);
});

test("finance retains payout and refund actions inside shared workspace", () => {
  assert.ok(finance.includes('AdminWorkspaceShell active="/admin/finance"'));
  for (const action of ["updatePayoutStatus", "generatePayoutDrafts", "syncProcessedRefundPayouts", "prepareRazorpayXHotelPayoutTransfer", "retryRazorpayXPayoutWebhook", "issuePartnerCommissionCreditNote"]) assert.ok(finance.includes(action));
});

test("customer and support modules use shared workspace without removing operations", () => {
  assert.ok(customers.includes('AdminWorkspaceShell active="/admin/customers"'));
  assert.match(customers, /setCustomerAccountFlag/);
  assert.ok(support.includes('AdminWorkspaceShell active="/admin/support"'));
  assert.match(support, /updateSupportTicket/);
  assert.match(support, /addSupportTicketMessage/);
});

test("cancellations, reviews and staff use shared shell and retain admin actions", () => {
  assert.ok(cancellations.includes('AdminWorkspaceShell active="/admin/cancellations"'));
  for (const action of ["prepareCancellationRefund", "dispatchCancellationRefund", "reconcileCancellationRefund", "prepareFailedRefundRetry"]) assert.ok(cancellations.includes(action));
  assert.ok(reviews.includes('AdminWorkspaceShell active="/admin/reviews"'));
  assert.ok(reviews.includes("moderateHotelReview"));
  assert.ok(staff.includes('AdminWorkspaceShell active="/admin/staff"'));
  assert.ok(staff.includes("assignStaffRole"));
  assert.ok(staff.includes("revokeStaffRole"));
});

test("GST, tax, notifications and platform settings use shared workspace and preserve actions", () => {
  assert.ok(gst.includes('AdminWorkspaceShell active="/admin/gst-reconciliation"'));
  assert.ok(gst.includes("GstReconciliationExport"));
  assert.ok(taxCompliance.includes('AdminWorkspaceShell active="/admin/tax-compliance"'));
  assert.ok(taxCompliance.includes("queuePartnerTaxComplianceReminders"));
  assert.ok(taxInvoice.includes('AdminWorkspaceShell active="/admin/tax-invoice-settings"'));
  assert.ok(taxInvoice.includes("saveTaxInvoiceSettings"));
  assert.ok(partnerTax.includes('AdminWorkspaceShell active="/admin/partner-tax"'));
  assert.ok(partnerTax.includes("reviewPartnerTaxProfile"));
  assert.ok(partnerTax.includes("reviewPartnerTaxDocument"));
  assert.ok(notifications.includes('AdminWorkspaceShell active="/admin/notifications"'));
  assert.ok(notifications.includes("sendAdminNotification"));
  assert.ok(notifications.includes("retryFailedNotificationEmails"));
  assert.ok(settings.includes('AdminWorkspaceShell active="/admin/settings"'));
  for (const action of ["savePlatformSetting", "saveCommercialTerms", "createFeaturedSlot"]) assert.ok(settings.includes(action));
});

test("shared admin module styles are responsive", () => {
  assert.match(css, /\.admin-module-kpis/);
  assert.match(css, /\.admin-property-table/);
  assert.match(css, /@media\(max-width:700px\)\{\.admin-module-page/);
});

test("hotel approval readiness is enforced inside the database RPC", async () => {
  const migration = await readFile(new URL("../supabase/migrations/20270102063000_enforce_hotel_go_live_checks_in_status_rpc.sql", import.meta.url), "utf8");
  assert.match(migration, /for update/);
  assert.match(migration, /role::text = 'super_admin'/);
  for (const required of ["business_registration", "owner_identity", "address_proof"]) assert.ok(migration.includes(required));
  assert.match(migration, /newer\.created_at, newer\.id/);
  assert.match(migration, /room_categories/);
  assert.match(migration, /room_category_id is not null/);
  assert.match(migration, /rate_plans/);
  assert.match(migration, /hotel_photos/);
  assert.match(migration, /hotel_status_changed/);
  assert.match(migration, /revoke all on function public\.admin_update_hotel_status\(uuid, text, text\) from public, anon/);
});
