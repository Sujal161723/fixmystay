import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);
const finance = await readFile(new URL("app/actions/admin-finance.ts", root), "utf8");
const customerCancel = await readFile(new URL("supabase/migrations/20270102220000_atomic_customer_booking_cancellation_request.sql", root), "utf8");
const partnerReview = await readFile(new URL("supabase/migrations/20270102210000_atomic_partner_cancellation_request_review.sql", root), "utf8");
const refundOps = await readFile(new URL("supabase/migrations/202612310031_cancellation_refund_operations.sql", root), "utf8");
const refundFailure = await readFile(new URL("supabase/migrations/202612310032_refund_failed_webhook_reconciliation.sql", root), "utf8");

test("customer cancellation request is authenticated, owner-scoped, status-limited and duplicate-safe", () => {
  assert.match(customerCancel, /auth\.uid\(\)/);
  assert.match(customerCancel, /customer_user_id = v_user_id/);
  assert.match(customerCancel, /status::text not in \('hold', 'confirmed'\)/);
  assert.match(customerCancel, /active cancellation request already exists/i);
  assert.match(customerCancel, /booking_events/);
  assert.match(customerCancel, /revoke all on function public\.customer_request_booking_cancellation/);
});

test("partner cancellation review requires approved property ownership and prevents late rejection", () => {
  assert.match(partnerReview, /v_hotel\.status::text <> 'approved'/);
  assert.match(partnerReview, /hotel_owner.*hotel_staff/s);
  assert.match(partnerReview, /refund processing has already started/i);
  assert.match(partnerReview, /for update/i);
  assert.match(partnerReview, /booking_events/);
});

test("refund preparation is Super Admin-only, captured-payment-only and idempotent", () => {
  assert.match(refundOps, /role::text = 'super_admin'/);
  assert.match(refundOps, /v_request\.status <> 'under_review'/);
  assert.match(refundOps, /status = 'captured'/);
  assert.match(refundOps, /unique/);
  assert.match(refundOps, /'cancel_' \|\| replace/);
  assert.match(refundOps, /status = 'refund_required'/);
});

test("refund webhook handles duplicate, full and partial refunds without false completion", () => {
  assert.match(refundOps, /on conflict\(provider_event_id\) do nothing/i);
  assert.match(refundOps, /partial_refund_manual_review/);
  assert.match(refundOps, /status='processed'/);
  assert.match(refundOps, /status='completed'/);
  assert.match(refundOps, /grant execute on function public\.webhook_mark_razorpay_refund_processed.*service_role/s);
});

test("failed refunds remain manual-review cases and do not mark bookings refunded", () => {
  assert.match(refundFailure, /status = 'failed'/);
  assert.match(refundFailure, /manual review is required/i);
  assert.match(refundFailure, /booking remains active/i);
  assert.doesNotMatch(refundFailure, /set status\s*=\s*'refunded'/i);
});

test("admin cancellation refund actions require Super Admin and surface provider errors", () => {
  assert.match(finance, /prepareCancellationRefund/);
  assert.match(finance, /dispatchCancellationRefund/);
  assert.match(finance, /reconcileCancellationRefund/);
  assert.match(finance, /prepareFailedRefundRetry/);
  assert.match(finance, /role", "super_admin"/);
  assert.match(finance, /razorpay-payments\/refund/);
  assert.match(finance, /razorpay-payments\/reconcile-refund/);
  assert.match(finance, /data\?\.error/);
});

const refundFailureGuard = await readFile(
  new URL("supabase/migrations/20270102150001_guard_stale_failed_refund_webhooks.sql", root),
  "utf8",
);

test("stale failed-refund webhooks cannot overwrite a newer or completed refund", () => {
  assert.match(refundFailureGuard, /provider_refund_id is not null and v_operation\.provider_refund_id <> p_refund_id/i);
  assert.match(refundFailureGuard, /status in \('processed','partial_manual_review'\)/i);
  assert.match(refundFailureGuard, /return 'stale_failed_event_ignored'/i);
  assert.match(refundFailureGuard, /on conflict\(provider_event_id\) do nothing/i);
  assert.match(refundFailureGuard, /order by created_at desc limit 1 for update/i);
  assert.match(refundFailureGuard, /status = 'failed'/i);
  assert.doesNotMatch(refundFailureGuard, /update public\.payment_attempts[\s\S]*?status\s*=\s*'refunded'/i);
});

const refundRetryWebhookGuard = await readFile(
  new URL("supabase/migrations/20270102160000_ignore_late_webhooks_from_retried_refunds.sql", root),
  "utf8",
);

test("late refund webhooks from archived retry attempts cannot affect the active retry", () => {
  assert.match(refundRetryWebhookGuard, /refund_operation_attempt_history h[\s\S]*?h\.provider_refund_id = p_refund_id/i);
  assert.match(refundRetryWebhookGuard, /return 'stale_failed_event_ignored'/i);
  assert.match(refundRetryWebhookGuard, /return 'stale_historical_refund_event'/i);
  assert.match(refundRetryWebhookGuard, /v_operation\.provider_refund_id is not null and v_operation\.provider_refund_id<>p_refund_id/i);
  assert.match(refundRetryWebhookGuard, /on conflict\(provider_event_id\) do nothing/i);
  assert.match(refundRetryWebhookGuard, /Cumulative refunds exceed the approved refund amount/i);
});

const duplicateRefundIdentity = await readFile(
  new URL("supabase/migrations/20270104160000_bind_duplicate_refund_ids_to_original_payment.sql", root),
  "utf8",
);

test("duplicate Razorpay refund IDs must match the original refund amount and payment operation", () => {
  assert.match(duplicateRefundIdentity, /select amount_paise,refund_operation_id,payment_attempt_id/i);
  assert.match(duplicateRefundIdentity, /v_existing_amount<>p_refund_amount_paise/i);
  assert.match(duplicateRefundIdentity, /v_existing_operation_id<>v_operation\.id/i);
  assert.match(duplicateRefundIdentity, /v_existing_attempt_id<>v_attempt\.id/i);
  assert.match(duplicateRefundIdentity, /order by created_at desc limit 1 for update/i);
  assert.match(duplicateRefundIdentity, /refund_operation_attempt_history h[\\s\\S]*?h\\.provider_refund_id=p_refund_id/i);
  assert.match(duplicateRefundIdentity, /return 'stale_historical_refund_event'/i);
  assert.match(duplicateRefundIdentity, /v_operation\.provider_refund_id is not null and v_operation\.provider_refund_id<>p_refund_id/i);
  assert.match(duplicateRefundIdentity, /already linked to a different amount or payment operation/i);
  assert.match(duplicateRefundIdentity, /grant execute on function public\.webhook_mark_razorpay_refund_processed\(text,text,bigint,text\) to service_role/i);
});
