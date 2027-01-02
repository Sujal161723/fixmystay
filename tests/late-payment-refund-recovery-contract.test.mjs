import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync("supabase/migrations/20270102240000_late_payment_refund_recovery.sql", "utf8");
const action = readFileSync("app/actions/admin-finance.ts", "utf8");
const page = readFileSync("app/admin/cancellations/page.tsx", "utf8");
const edge = readFileSync("supabase/functions/razorpay-payments/index.ts", "utf8");

test("late payment recovery is restricted to global super admins and late captured payments", () => {
  assert.match(migration, /ur\.role::text\s*=\s*'super_admin'\s+and\s+ur\.hotel_id\s+is\s+null/i);
  assert.match(migration, /v_attempt\.status\s*<>\s*'refund_required'/i);
  assert.match(migration, /v_attempt\.provider\s*<>\s*'razorpay'/i);
  assert.match(migration, /'late_capture_'\s*\|\|\s*replace\(v_attempt\.id::text/i);
  assert.match(migration, /alter column cancellation_request_id drop not null/i);
});

test("late recovery operations remain visible in the admin refund list", () => {
  assert.match(migration, /left join public\.booking_cancellation_requests cr/i);
  assert.match(migration, /admin_list_late_payment_refund_candidates/i);
  assert.match(page, /Late captured payments/);
  assert.match(page, /dispatchLatePaymentRefund/);
});

test("late refund dispatch uses the approved operation and stable provider idempotency key", () => {
  assert.match(edge, /refund-late-payment/);
  assert.match(edge, /admin_prepare_late_payment_refund/);
  assert.match(edge, /X-Refund-Idempotency/);
  assert.match(edge, /recovery_type:\s*"late_capture"/);
  assert.match(action, /refund-late-payment/);
  assert.match(action, /Global%20Super%20Admin%20access%20required/);
});
