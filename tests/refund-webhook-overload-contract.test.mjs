import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);
const edge = await readFile(new URL("supabase/functions/razorpay-payments/index.ts", root), "utf8");
const migration = await readFile(new URL("supabase/migrations/20270104160000_bind_duplicate_refund_ids_to_original_payment.sql", root), "utf8");

test("all active Razorpay refund reconciliation calls supply a provider event ID", () => {
  const calls = [...edge.matchAll(/webhook_mark_razorpay_refund_processed",\s*\{([\s\S]*?)\}\s*\)/g)];
  assert.equal(calls.length, 2, "expected webhook and admin reconciliation call paths");
  for (const call of calls) {
    assert.match(call[1], /p_payment_id:/);
    assert.match(call[1], /p_refund_id:/);
    assert.match(call[1], /p_refund_amount_paise:/);
    assert.match(call[1], /p_event_id:/);
  }
});

test("refund webhook database function is the four-argument overload only for service_role", () => {
  assert.match(migration, /create or replace function public\.webhook_mark_razorpay_refund_processed\(\s*p_payment_id text,p_refund_id text,p_refund_amount_paise bigint,p_event_id text/s);
  assert.match(migration, /revoke all on function public\.webhook_mark_razorpay_refund_processed\(text,text,bigint,text\) from public,anon,authenticated/i);
  assert.match(migration, /grant execute on function public\.webhook_mark_razorpay_refund_processed\(text,text,bigint,text\) to service_role/i);
});

test("duplicate refund ID is bound to the original amount, refund operation and payment attempt", () => {
  assert.match(migration, /select amount_paise,refund_operation_id,payment_attempt_id/i);
  assert.match(migration, /v_existing_amount<>p_refund_amount_paise/i);
  assert.match(migration, /v_existing_operation_id<>v_operation\.id/i);
  assert.match(migration, /v_existing_attempt_id<>v_attempt\.id/i);
});
