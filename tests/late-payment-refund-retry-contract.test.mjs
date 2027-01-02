import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);
const retryMigration = await readFile(new URL("supabase/migrations/20270102250000_generalize_failed_refund_retry_for_late_recovery.sql", root), "utf8");
const repeatedRetryMigration = await readFile(new URL("supabase/migrations/20270102260000_allow_repeated_late_refund_retries.sql", root), "utf8");
const finance = await readFile(new URL("app/actions/admin-finance.ts", root), "utf8");
const page = await readFile(new URL("app/admin/cancellations/page.tsx", root), "utf8");
const edge = await readFile(new URL("supabase/functions/razorpay-payments/index.ts", root), "utf8");

test("failed refund retry is global-admin-only and provider-failure-only", () => {
  assert.match(retryMigration, /ur\.role::text\s*=\s*'super_admin'\s+and\s+ur\.hotel_id\s+is\s+null/i);
  assert.match(retryMigration, /v_operation\.status\s*<>\s*'failed'/i);
  assert.match(retryMigration, /v_operation\.provider_refund_id\s+is\s+null/i);
  assert.match(retryMigration, /v_attempt\.status\s+<>\s*'refund_required'/i);
  assert.match(retryMigration, /refund_operation_attempt_history/i);
  assert.match(retryMigration, /provider_refund_id\s*=\s*null/i);
  assert.match(retryMigration, /status\s*=\s*'initiated'/i);
});

test("late-payment retries are distinct from cancellation retries and support repeated failures", () => {
  assert.match(retryMigration, /v_operation\.cancellation_request_id\s+is\s+null/i);
  assert.match(retryMigration, /'late_retry_'/i);
  assert.match(repeatedRetryMigration, /idempotency_key not like 'late_%'/i);
  assert.match(finance, /admin_retry_failed_refund_operation/);
  assert.match(page, /op\.status === "failed" && op\.provider_refund_id/);
  assert.match(page, /Send late refund retry to Razorpay/);
});

test("late retry dispatch continues through the authenticated edge endpoint", () => {
  assert.match(edge, /refund-late-payment/);
  assert.match(edge, /admin_prepare_late_payment_refund/);
  assert.match(edge, /X-Refund-Idempotency/);
  assert.match(edge, /authHeader\.replace\(\/\^Bearer\\s\+\/i/);
});
