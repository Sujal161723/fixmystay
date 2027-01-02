import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const invoice = await readFile(new URL("../supabase/functions/partner-commission-invoice/index.ts", import.meta.url), "utf8");
const creditNote = await readFile(new URL("../supabase/functions/partner-commission-credit-note/index.ts", import.meta.url), "utf8");
const dispatch = await readFile(new URL("../supabase/functions/notification-email-dispatch/index.ts", import.meta.url), "utf8");

test("commission invoice and credit note PDFs require an authenticated owner-scoped RPC", () => {
  for (const source of [invoice, creditNote]) {
    assert.match(source, /auth\.getUser\(\)/);
    assert.match(source, /partner_get_own_commission/);
    assert.match(source, /storage\.from\("partner-invoices"\)/);
    assert.match(source, /createSignedUrl\(path!?,300\)/);
  }
  assert.match(invoice, /partner_create_commission_invoice/);
});

test("failed PDF metadata persistence compensates by removing the uploaded invoice or credit note", () => {
  assert.match(invoice, /if\(saveErr\)\{await admin\.storage\.from\("partner-invoices"\)\.remove\(\[path\]\)/);
  assert.match(creditNote, /if\(updateError\)\{await admin\.storage\.from\("partner-invoices"\)\.remove\(\[path\]\)/);
});

test("invoice email state is queued only when an outbox record exists", () => {
  assert.match(invoice, /notification_email_outbox/);
  assert.match(invoice, /if\(queued\?\.id\)/);
  assert.match(invoice, /status:"email_queued",email_queued_at/);
  assert.doesNotMatch(invoice, /status:"email_sent"/);
});

test("email dispatcher requires its shared secret and provider configuration", () => {
  assert.match(dispatch, /EMAIL_DISPATCH_SECRET/);
  assert.match(dispatch, /RESEND_API_KEY/);
  assert.match(dispatch, /EMAIL_FROM/);
  assert.match(dispatch, /401/);
});

test("credit-note email notification can recover after PDF generation has already completed", () => {
  const hotelLookup = creditNote.indexOf('const {data:hotelRef}');
  const notificationLookup = creditNote.indexOf("const {data:existingNotice}");
  const signedUrl = creditNote.indexOf("createSignedUrl(path,300)");
  assert.ok(hotelLookup > 0, "hotel owner lookup should be available for notification recovery");
  assert.ok(notificationLookup > hotelLookup, "notification recovery must run after PDF generation, including when the PDF already exists");
  assert.ok(signedUrl > notificationLookup, "notification recovery should run before returning the signed PDF URL");
  assert.match(creditNote, /user_id:hotel\.owner_user_id/);
  assert.match(creditNote, /onConflict:"user_id,dedupe_key",ignoreDuplicates:true/);
  assert.match(creditNote, /eq\("user_id",hotel\.owner_user_id\).*eq\("dedupe_key",dedupeKey\)/);
  assert.match(creditNote, /const notice=createdNotice\?\?existingNotice/);
  assert.match(creditNote, /notification_email_outbox/);
  assert.match(creditNote, /EMAIL_DISPATCH_SECRET/);
});

test("credit-note notifications use a database-enforced per-user idempotency key", async () => {
  const migration = await readFile(
    new URL("../supabase/migrations/20270102120000_add_notification_dedupe_key.sql", import.meta.url),
    "utf8",
  );
  assert.match(migration, /add column if not exists dedupe_key text/i);
  assert.match(migration, /unique index if not exists user_notifications_user_dedupe_key/i);
  assert.match(migration, /\(user_id, dedupe_key\)/i);
  assert.match(creditNote, /dedupeKey="commission-credit-note:"\+id\+":ready"/);
  assert.match(creditNote, /onConflict:"user_id,dedupe_key",ignoreDuplicates:true/);
  assert.match(creditNote, /eq\("dedupe_key",dedupeKey\)/);
});

test("commission invoice notifications use owner-scoped database idempotency and recover on retries", () => {
  assert.match(invoice, /if\(hotel\?\.owner_user_id\)/);
  assert.match(invoice, /dedupeKey="commission-invoice:"\+invoiceId\+":ready"/);
  assert.match(invoice, /onConflict:"user_id,dedupe_key",ignoreDuplicates:true/);
  assert.match(invoice, /eq\("user_id",hotel\.owner_user_id\)/);
  assert.match(invoice, /eq\("dedupe_key",dedupeKey\)/);
  assert.doesNotMatch(invoice, /if\(hotel&&!existing\?\.email_queued_at\)/);
  assert.match(invoice, /notification_email_outbox/);
});

test("commission GST is rounded once before splitting intra-state tax", async () => {
  const migration = await readFile(
    new URL("../supabase/migrations/20270102130000_fix_commission_invoice_tax_rounding.sql", import.meta.url),
    "utf8",
  );
  assert.match(migration, /v_tax:=round\(p\.commission_paise::numeric\*s\.gst_rate_bps\/10000\)::bigint/i);
  assert.match(migration, /v_cgst:=v_tax\/2/i);
  assert.match(migration, /v_sgst:=v_tax-v_cgst/i);
  assert.match(migration, /v_igst:=v_tax/i);
  assert.match(migration, /total_tax_paise = cgst_paise \+ sgst_paise \+ igst_paise/i);
  assert.match(migration, /invoice_total_paise = taxable_value_paise \+ total_tax_paise/i);

  // 6 paise at 18% is 1.08 paise GST: round once to 1,
  // then allocate the remainder so the split never creates 2 paise.
  const totalTaxPaise = Math.round((6 * 1800) / 10000);
  const cgstPaise = Math.floor(totalTaxPaise / 2);
  const sgstPaise = totalTaxPaise - cgstPaise;
  assert.equal(totalTaxPaise, 1);
  assert.equal(cgstPaise + sgstPaise, totalTaxPaise);
});

test("refund credit-note issuance serializes per booking and caps cumulative reductions", async () => {
  const migration = await readFile(
    new URL("../supabase/migrations/20270102140000_harden_commission_credit_note_refund_reconciliation.sql", import.meta.url),
    "utf8",
  );
  assert.match(migration, /hotel_payout_items[\s\S]*?for update/i);
  assert.match(migration, /v_used\+r\.refund_amount_paise>item\.gross_paise/i);
  assert.match(migration, /round\(item\.commission_paise::numeric\*\(v_used\+r\.refund_amount_paise\)\/item\.gross_paise\)::bigint-v_taxable_used/i);
  assert.match(migration, /cumulative credit-note taxable reduction exceeds the original invoice taxable value/i);
  assert.match(migration, /v_tax:=round\(v_taxable::numeric\*inv\.gst_rate_bps\/10000\)::bigint/i);
  assert.match(migration, /v_cgst:=v_tax\/2/i);
  assert.match(migration, /v_sgst:=v_tax-v_cgst/i);
  assert.match(migration, /total_tax_reduction_paise = cgst_reduction_paise \+ sgst_reduction_paise \+ igst_reduction_paise/i);
  assert.match(migration, /credit_total_paise = taxable_reduction_paise \+ total_tax_reduction_paise/i);

  const totalTaxPaise = Math.round((6 * 1800) / 10000);
  const cgstPaise = Math.floor(totalTaxPaise / 2);
  const sgstPaise = totalTaxPaise - cgstPaise;
  assert.equal(totalTaxPaise, 1);
  assert.equal(cgstPaise + sgstPaise, totalTaxPaise);
});
