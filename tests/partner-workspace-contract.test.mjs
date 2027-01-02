import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const shell = await readFile(new URL("../components/partner/partner-workspace-shell.tsx", import.meta.url), "utf8");
const dashboard = await readFile(new URL("../app/partner/dashboard/page.tsx", import.meta.url), "utf8");
const notifications = await readFile(new URL("../app/partner/notifications/page.tsx", import.meta.url), "utf8");
const bookings = await readFile(new URL("../app/partner/bookings/page.tsx", import.meta.url), "utf8");
const calendar = await readFile(new URL("../app/partner/calendar/page.tsx", import.meta.url), "utf8");
const cancellations = await readFile(new URL("../app/partner/cancellations/page.tsx", import.meta.url), "utf8");
const kyc = await readFile(new URL("../app/partner/kyc/page.tsx", import.meta.url), "utf8");
const tax = await readFile(new URL("../app/partner/tax-profile/page.tsx", import.meta.url), "utf8");
const payoutSettings = await readFile(new URL("../app/partner/payout-settings/page.tsx", import.meta.url), "utf8");
const payouts = await readFile(new URL("../app/partner/payouts/page.tsx", import.meta.url), "utf8");
const reports = await readFile(new URL("../app/partner/reports/page.tsx", import.meta.url), "utf8");
const adminKyc = await readFile(new URL("../app/admin/kyc/page.tsx", import.meta.url), "utf8");
const adminTax = await readFile(new URL("../app/admin/partner-tax/page.tsx", import.meta.url), "utf8");
const adminBank = await readFile(new URL("../app/admin/payout-bank/page.tsx", import.meta.url), "utf8");
const partnerInvoice = await readFile(new URL("../app/partner/invoices/[id]/page.tsx", import.meta.url), "utf8");
const partnerInvoiceIndex = await readFile(new URL("../app/partner/invoices/page.tsx", import.meta.url), "utf8");
const partnerCredit = await readFile(new URL("../app/partner/credit-notes/[id]/page.tsx", import.meta.url), "utf8");
const adminShell = await readFile(new URL("../components/admin/admin-workspace-shell.tsx", import.meta.url), "utf8");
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


test("partner booking operations use the shared workspace without losing filters or lifecycle actions", () => {
  assert.ok(bookings.includes('PartnerWorkspaceShell active="/partner/bookings"'));
  assert.match(bookings, /reassignBookingRoom/);
  assert.match(bookings, /checkInBooking/);
  assert.match(bookings, /checkOutBooking/);
  assert.match(bookings, /URLSearchParams/);
  assert.match(bookings, /range\(/);
});

test("partner calendar uses shared workspace and retains inventory block controls", () => {
  assert.ok(calendar.includes('PartnerWorkspaceShell active="/partner/calendar"'));
  assert.match(calendar, /createRoomInventoryBlock/);
  assert.match(calendar, /releaseRoomInventoryBlock/);
  assert.match(calendar, /partner_list_room_inventory_blocks/);
});

test("partner cancellations use shared workspace and retain finance-safe review actions", () => {
  assert.ok(cancellations.includes('PartnerWorkspaceShell active="/partner/cancellations"'));
  assert.match(cancellations, /reviewCancellationRequest/);
  assert.match(cancellations, /approved_pending_refund/);
  assert.match(cancellations, /Reject request/);
});

test("partner workspace property context has responsive styling", () => {
  assert.match(css, /partner-sidebar-property/);
  assert.match(css, /partner-topbar-title/);
});


test("partner finance and compliance pages use shared workspace and preserve workflows", () => {
  assert.ok(kyc.includes('PartnerWorkspaceShell active="/partner/kyc"'));
  for (const action of ["uploadHotelKycDocument", "submitPropertyForReview", "hotel_kyc_documents"]) assert.ok(kyc.includes(action));
  assert.ok(tax.includes('PartnerWorkspaceShell active="/partner/tax-profile"'));
  for (const action of ["submitPartnerTaxProfile", "uploadPartnerTaxDocument", "partner_list_own_tax_document_audit"]) assert.ok(tax.includes(action));
  assert.ok(payoutSettings.includes('PartnerWorkspaceShell active="/partner/payout-settings"'));
  for (const action of ["submitPayoutBankProfile", "createRazorpayXBeneficiary", "partner_list_payout_bank_profile_history"]) assert.ok(payoutSettings.includes(action));
  assert.ok(payouts.includes('PartnerWorkspaceShell active="/partner/payouts"'));
  for (const action of ["partner_list_own_payout_items", "settlement_invoice_number", "/receipt"]) assert.ok(payouts.includes(action));
  assert.ok(reports.includes('PartnerWorkspaceShell active="/partner/reports"'));
  for (const action of ["MonthlyFinancialExport", "hotel_payouts", "from(\"bookings\")", "occupiedNights"]) assert.ok(reports.includes(action));
});


test("finance document and admin compliance pages share their workspaces", () => {
 assert.ok(adminKyc.includes('AdminWorkspaceShell active="/admin/kyc"'));
 assert.match(adminKyc,/reviewKycDocument/);
 assert.match(adminKyc,/hotel_kyc_documents/);
 assert.ok(adminBank.includes('AdminWorkspaceShell active="/admin/payout-bank"'));
 assert.match(adminBank,/reviewPayoutBankProfile/);
 assert.match(adminBank,/admin_list_payout_beneficiary_status/);
 assert.ok(partnerInvoice.includes('PartnerWorkspaceShell active="/partner/invoices"'));
 assert.match(partnerInvoice,/partner_get_own_commission_invoice/);
 assert.match(partnerInvoice,/generatePartnerCreditNotePdf/);
 assert.ok(partnerCredit.includes('PartnerWorkspaceShell active="/partner/invoices"'));
 assert.match(partnerCredit,/partner_get_own_commission_credit_note/);
 for (const route of ["/admin/kyc","/admin/partner-tax","/admin/payout-bank"]) assert.ok(adminShell.includes(route));
});


test("partner invoice index is property-scoped and links to invoice and credit-note details", () => {
 assert.ok(partnerInvoiceIndex.includes('PartnerWorkspaceShell active="/partner/invoices"'));
 assert.match(partnerInvoiceIndex,/from\("partner_commission_invoices"\)/);
 assert.match(partnerInvoiceIndex,/eq\("hotel_id",hotel\.id\)/);
 assert.match(partnerInvoiceIndex,/createSignedUrl/);
 assert.match(partnerInvoiceIndex,/href=\{"\/partner\/invoices\/"\+row\.id\}/);
});


test("partner invoice and credit-note detail pages retain property context", async () => {
 const invoiceDetail = await readFile(new URL("../app/partner/invoices/[id]/page.tsx", import.meta.url), "utf8");
 const creditDetail = await readFile(new URL("../app/partner/credit-notes/[id]/page.tsx", import.meta.url), "utf8");
 for (const page of [invoiceDetail, creditDetail]) {
  assert.ok(page.includes('active="/partner/invoices"'));
  assert.ok(page.includes('hotelName={hotelName}'));
  assert.ok(page.includes('from("hotels").select("name,status")'));
 }
});


test("paid partner payouts expose idempotent commission invoice action", async () => {
 const payouts = await readFile(new URL("../app/partner/payouts/page.tsx", import.meta.url), "utf8");
 assert.ok(payouts.includes("generatePartnerCommissionInvoice"));
 assert.ok(payouts.includes('p.status==="paid"'));
 assert.ok(payouts.includes('name="payout_id"'));
 assert.ok(payouts.includes('invoiceByPayout.has(p.id)'));
});


test("partner tax profile resolves owner and assigned staff property context", () => {
 assert.match(tax,/select\("id,name,city,status"\)/);
 assert.match(tax,/in\("role",\["hotel_owner","hotel_staff"\]\)/);
 assert.match(tax,/hotelStatus=\{hotel\?\.status\}/);
});


test("commission invoice only records email queued when an outbox job exists and checks PDF record persistence", async () => {
 const invoiceFunction = await readFile(new URL("../supabase/functions/partner-commission-invoice/index.ts", import.meta.url), "utf8");
 assert.match(invoiceFunction,/if\(queued\?\.id\)\{/);
 assert.match(invoiceFunction,/status:"email_queued",email_queued_at:new Date\(\)\.toISOString\(\)/);
 assert.match(invoiceFunction,/if\(saveErr\)\{await admin\.storage\.from\("partner-invoices"\)\.remove\(\[path\]\)/);
 assert.doesNotMatch(invoiceFunction,/status:queued\?\.id\?"email_queued":"pdf_ready",email_queued_at/);
});

test("primary property photo selection is atomic, owner-scoped and audited", async () => {
 const action = await readFile(new URL("../app/actions/partner-property.ts", import.meta.url), "utf8");
 const migration = await readFile(new URL("../supabase/migrations/20270102061627_partner_primary_hotel_photo_atomic.sql", import.meta.url), "utf8");
 assert.match(action,/rpc\("partner_set_primary_hotel_photo"/);
 assert.doesNotMatch(action,/update\(\{is_primary:false\}\)/);
 assert.doesNotMatch(action,/update\(\{is_primary:true\}\)/);
 assert.match(migration,/create unique index if not exists hotel_photos_one_primary_per_hotel_idx/);
 assert.match(migration,/for update of h/);
 assert.match(migration,/h\.owner_user_id = v_user/);
 assert.match(migration,/ur\.role = 'hotel_owner'/);
 assert.match(migration,/partner_primary_hotel_photo_changed/);
 assert.match(migration,/revoke all on function public\.partner_set_primary_hotel_photo\(uuid\) from public, anon/);
});


test("partner owner context fails closed on query errors and ambiguous assignments", async () => {
 const action = await readFile(new URL("../app/actions/partner-property.ts", import.meta.url), "utf8");
 assert.match(action,/error: ownedError/);
 assert.match(action,/if \(ownedError\) redirect/);
 assert.match(action,/owned\?\.length \?\? 0\) > 1/);
 assert.match(action,/error: rolesError/);
 assert.match(action,/if \(rolesError\) redirect/);
 assert.match(action,/roles\?\.length \?\? 0\) > 1/);
 assert.match(action,/owner_user_id", userId\)/);
 assert.match(action,/error: hotelError/);
 assert.match(action,/if \(hotelError\) redirect/);
});


test("admin partner tax review exposes GST invoice readiness blockers and audit query errors", () => {
 assert.ok(adminTax.includes('AdminWorkspaceShell active="/admin/partner-tax"'));
 assert.match(adminTax,/platform_tax_invoice_settings/);
 assert.match(adminTax,/missingTaxFields/);
 assert.match(adminTax,/Invoice generation:/);
 assert.match(adminTax,/Do not enable invoicing until the legal supplier details/);
 assert.match(adminTax,/Audit history unavailable: \{auditError\.message\}/);
});


test("new verified partner accounts can sign in before a hotel application exists", async () => {
 const auth = await readFile(new URL("../app/actions/auth.ts", import.meta.url), "utf8");
 const dashboardPage = await readFile(new URL("../app/partner/dashboard/page.tsx", import.meta.url), "utf8");
 assert.match(auth, /export async function partnerLogin/);
 assert.match(auth, /signInWithPassword\(\{ email, password \}\)/);
 assert.match(auth, /redirect\("\/partner\/dashboard"\)/);
 assert.doesNotMatch(auth.slice(auth.indexOf("export async function partnerLogin"), auth.indexOf("export async function adminLogin")), /signInAndCheckRole/);
 assert.match(dashboardPage, /if \(!hotel\) \{/);
 assert.match(dashboardPage, /hasHotel=\{false\}/);
 assert.match(dashboardPage, /Start hotel registration/);
});

test("partner onboarding workspace hides hotel operations until a hotel exists", () => {
 assert.match(shell, /hasHotel = true/);
 assert.match(shell, /hasHotel \? groups : groups\.slice\(0, 1\)/);
});
