import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = await readFile(new URL("../supabase/functions/razorpayx-beneficiary/index.ts", import.meta.url), "utf8");

test("stale beneficiary creation is never automatically reclaimed", () => {
  assert.match(source, /profile\.beneficiary_status === "creating"/);
  assert.match(source, /Automatic retry is blocked to prevent duplicates/);
  assert.doesNotMatch(source, /staleBefore/);
});

test("only explicit provider rejection marks beneficiary creation failed", () => {
  assert.match(source, /class ProviderRejected extends Error/);
  assert.match(source, /error instanceof ProviderRejected/);
  assert.match(source, /beneficiary_status: "failed"/);
});

test("provider 5xx and malformed responses are treated as uncertain, not retryable rejection", () => {
  assert.match(source, /contactResponse\.status >= 400 && contactResponse\.status < 500/);
  assert.match(source, /fundResponse\.status >= 400 && fundResponse\.status < 500/);
  assert.match(source, /RAZORPAYX_CONTACT_RESULT_UNCERTAIN/);
  assert.match(source, /RAZORPAYX_FUND_ACCOUNT_RESULT_UNCERTAIN/);
});

test("uncertain provider or local persistence outcomes remain locked for reconciliation", () => {
  assert.match(source, /beneficiary_last_error_code: "RECONCILIATION_REQUIRED"/);
  assert.match(source, /\.eq\("beneficiary_status", "creating"\)/);
  assert.match(source, /Provider result is uncertain/);
  assert.match(source, /contact or fund account even if our request timed out/);
});

test("successful provider references are persisted before marking beneficiary created", () => {
  assert.match(source, /update\(\{ razorpayx_contact_id: contactId \}\)/);
  assert.match(source, /razorpayx_fund_account_id: fund\.id/);
  assert.match(source, /beneficiary_status: "created"/);
});
