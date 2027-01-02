import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const bookingAction = await readFile(new URL("../app/actions/booking.ts", import.meta.url), "utf8");
const holdMigration = await readFile(new URL("../supabase/migrations/202612310011_customer_search_and_booking_holds.sql", import.meta.url), "utf8");
const paymentMigration = await readFile(new URL("../supabase/migrations/202612310012_razorpay_payment_lifecycle.sql", import.meta.url), "utf8");
const refundMigration = await readFile(new URL("../supabase/migrations/202612310031_cancellation_refund_operations.sql", import.meta.url), "utf8");
const razorpayFunction = await readFile(new URL("../supabase/functions/razorpay-payments/index.ts", import.meta.url), "utf8");
const lateRefundMigration = await readFile(new URL("../supabase/migrations/202612310022_razorpay_refund_reconciliation.sql", import.meta.url), "utf8");

test("customer booking hold is authenticated, account-gated and server-priced", () => {
  assert.match(bookingAction, /auth\.getClaims\(\)/);
  assert.match(bookingAction, /customer_account_flags/);
  assert.match(bookingAction, /if \(flagError \|\| accountFlag\?\.blocked\)/);
  assert.match(bookingAction, /rpc\("customer_create_booking_hold"/);
  assert.doesNotMatch(bookingAction, /total_amount_paise\s*:/);
  assert.match(holdMigration, /security definer/i);
  assert.match(holdMigration, /set search_path\s*=\s*''/i);
  assert.match(holdMigration, /v_expiry timestamptz := now\(\) \+ interval '10 minutes'/i);
  assert.match(holdMigration, /when exclusion_violation/i);
  assert.match(holdMigration, /grant execute[\s\S]*to authenticated/i);
  assert.match(holdMigration, /from public, anon/i);
});

test("Razorpay webhook confirms only matching amount and currency; late capture requires refund", () => {
  assert.match(paymentMigration, /p_amount_paise <> v_attempt\.amount_paise/i);
  assert.match(paymentMigration, /upper\(p_currency\) <> upper\(v_attempt\.currency\)/i);
  assert.match(paymentMigration, /then 'captured' else 'refund_required'/i);
  assert.match(paymentMigration, /payment_captured_late/i);
  assert.match(paymentMigration, /grant execute[\s\S]*to service_role/i);
});

test("cancellation refunds are idempotent and partial refunds remain manual-review cases", () => {
  assert.match(refundMigration, /idempotency_key text not null unique/i);
  assert.match(refundMigration, /'cancel_' \|\| replace\(v_request\.id::text, '-', ''\)/i);
  assert.match(refundMigration, /partial_manual_review/i);
  assert.match(refundMigration, /Super Admin access required/i);
  assert.match(refundMigration, /duplicate_event/i);
  assert.match(lateRefundMigration, /p_refund_amount_paise\s*<>\s*v_attempt\.amount_paise/i);
});

const reassignmentMigration = await readFile(new URL("../supabase/migrations/20270103214000_harden_booking_room_reassignment.sql", import.meta.url), "utf8");

test("partner and admin room reassignment reject stale holds and lock rooms deterministically", () => {
  assert.equal((reassignmentMigration.match(/Expired booking holds cannot be reassigned/g) ?? []).length, 2);
  assert.equal((reassignmentMigration.match(/order by r\.id\s+for update/gi) ?? []).length, 2);
  assert.match(reassignmentMigration, /partner_reassign_booking_room/i);
  assert.match(reassignmentMigration, /admin_reassign_booking_room/i);
  assert.match(reassignmentMigration, /revoke all on function public\.partner_reassign_booking_room/i);
  assert.match(reassignmentMigration, /revoke all on function public\.admin_reassign_booking_room/i);
  assert.match(reassignmentMigration, /when exclusion_violation/i);
});


test("payment capture is serialized per attempt and per booking; late competing captures cannot confirm twice", () => {
  assert.match(paymentMigration, /where provider_order_id=p_order_id for update/i);
  assert.match(paymentMigration, /if v_attempt\.provider_payment_id is not null/i);
  assert.match(paymentMigration, /v_attempt\.provider_payment_id=p_payment_id and v_attempt\.status in \('captured','refund_required','refunded'\)/i);
  assert.match(paymentMigration, /where id=v_attempt\.booking_id for update/i);
  assert.match(paymentMigration, /case when v_booking\.status='hold' and v_booking\.hold_expires_at > now\(\)\s+then 'captured' else 'refund_required' end/i);
  assert.match(paymentMigration, /where id=v_booking\.id/i);
  assert.match(paymentMigration, /payment_captured_late/i);
  assert.match(razorpayFunction, /hmacSha256\(webhookSecret, raw\)/);
  assert.match(razorpayFunction, /if \(!safeEqual\(supplied, expected\)\)/);
  assert.match(razorpayFunction, /webhook_confirm_razorpay_payment/);
});


test("refund endpoints require canonical UUIDs for operation, cancellation and payment-attempt IDs", () => {
  assert.match(razorpayFunction, /test\(operationId\)/);
  assert.match(razorpayFunction, /test\(requestId\)/);
  assert.match(razorpayFunction, /test\(attemptId\)/);
  assert.equal((razorpayFunction.match(/\[1-8\]\[0-9a-f\]\{3\}/g) ?? []).length >= 3, true);
});

test("refund reconciliation validates provider refund identity and positive safe amount", () => {
  assert.match(razorpayFunction, /\^rfnd_\[A-Za-z0-9\]\+\$/);
  assert.match(razorpayFunction, /Number\.isSafeInteger\(operation\.amount_paise\)/);
  assert.match(razorpayFunction, /providerRefund\.payment_id !== operation\.provider_payment_id/);
});

test("approved cancellation refund validates payment ID, idempotency key and amount before provider call", () => {
  assert.match(razorpayFunction, /Approved refund details are invalid/);
  assert.match(razorpayFunction, /\^pay_\[A-Za-z0-9\]\+\$/);
  assert.match(razorpayFunction, /operation\.idempotency_key\.length < 8/);
});

test("approved late-capture refund validates payment ID, idempotency key and amount before provider call", () => {
  assert.match(razorpayFunction, /Approved late refund details are invalid/);
  assert.match(razorpayFunction, /recovery_type: "late_capture"/);
});


test("payment edge routes normalize JSON arrays and null bodies before accessing request fields", () => {
  assert.equal((razorpayFunction.match(/body = asRecord\(await req\.json\(\)\)/g) ?? []).length, 5);
  assert.match(razorpayFunction, /function asRecord\(value: unknown\)/);
});

test("payment verification keeps strict Razorpay order, payment and signature formats", () => {
  assert.match(razorpayFunction, /\^order_\[A-Za-z0-9\]\+\$/);
  assert.match(razorpayFunction, /\^pay_\[A-Za-z0-9\]\+\$/);
  assert.match(razorpayFunction, /\^\[a-f0-9\]\{64\}\$/i);
  assert.match(razorpayFunction, /customer_can_verify_razorpay_order/);
});
