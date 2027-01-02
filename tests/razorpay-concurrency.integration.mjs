import assert from "node:assert/strict";
import test from "node:test";
import { assertStagingTarget } from "./staging-target-guard.mjs";

const required = ["SUPABASE_URL","SUPABASE_ANON_KEY","SUPABASE_SERVICE_ROLE_KEY","FIXMYSTAY_TEST_CUSTOMER_ACCESS_TOKEN","FIXMYSTAY_TEST_BOOKING_ID","FIXMYSTAY_TEST_ENVIRONMENT","FIXMYSTAY_STAGING_PROJECT_REF","FIXMYSTAY_PRODUCTION_PROJECT_REF"];
const missing = required.filter((key) => !process.env[key]);
const enabled = process.env.RAZORPAY_TEST_MODE_CONFIRMED === "true" && missing.length === 0;

test("concurrent checkout creates and stores exactly one Razorpay order per booking", {
  skip: !enabled ? `Requires an isolated Razorpay Test Mode booking and integration credentials. Missing: ${missing.join(", ") || "RAZORPAY_TEST_MODE_CONFIRMED=true"}` : false,
}, async () => {
  assertStagingTarget();
  const base = process.env.SUPABASE_URL.replace(/\/$/, "");
  const bookingId = process.env.FIXMYSTAY_TEST_BOOKING_ID;
  assert.match(bookingId, /^[0-9a-f-]{36}$/i, "test booking ID must be a UUID");
  const requestCheckout = async () => {
    const response = await fetch(`${base}/functions/v1/razorpay-payments`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: process.env.SUPABASE_ANON_KEY, Authorization: `Bearer ${process.env.FIXMYSTAY_TEST_CUSTOMER_ACCESS_TOKEN}` },
      body: JSON.stringify({ booking_id: bookingId }), signal: AbortSignal.timeout(30_000),
    });
    return { status: response.status, body: await response.json().catch(() => ({})) };
  };
  const firstWave = await Promise.all(Array.from({ length: 8 }, () => requestCheckout()));
  const providerIds = firstWave.filter((item) => item.status === 200).map((item) => item.body.order_id);
  for (const item of firstWave) assert.ok(item.status === 200 || item.status === 409 || item.status === 202, `Unexpected checkout response ${item.status}: ${JSON.stringify(item.body)}`);
  let orderId = providerIds[0];
  for (let attempt = 0; !orderId && attempt < 12; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const retry = await requestCheckout();
    if (retry.status === 200) orderId = retry.body.order_id;
    else assert.ok(retry.status === 409 || retry.status === 202, `Unexpected retry response: ${JSON.stringify(retry.body)}`);
  }
  assert.ok(orderId, "checkout did not settle on a reusable order within the retry window");
  assert.match(orderId, /^order_[A-Za-z0-9]+$/);
  assert.ok(providerIds.every((id) => id === orderId), "parallel successful responses returned different Razorpay order IDs");
  const stable = await Promise.all(Array.from({ length: 3 }, () => requestCheckout()));
  for (const item of stable) {
    assert.equal(item.status, 200, `post-creation retry should reuse the existing order: ${JSON.stringify(item.body)}`);
    assert.equal(item.body.order_id, orderId, "retry created or returned a different order");
    assert.match(String(item.body.key_id), /^rzp_test_/, "deployed Edge Function is not using Razorpay Test Mode");
  }
  const dbResponse = await fetch(`${base}/rest/v1/payment_attempts?booking_id=eq.${encodeURIComponent(bookingId)}&select=provider_order_id,status`, {
    headers: { apikey: process.env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}` },
    signal: AbortSignal.timeout(15_000),
  });
  assert.equal(dbResponse.status, 200, "could not verify persisted payment attempt");
  const attempts = await dbResponse.json();
  assert.equal(attempts.length, 1, "booking must have exactly one persisted payment attempt");
  assert.equal(attempts[0].provider_order_id, orderId, "persisted payment attempt does not match Razorpay order");
});