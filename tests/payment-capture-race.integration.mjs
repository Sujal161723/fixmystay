import assert from "node:assert/strict";
import test from "node:test";
import { createHmac } from "node:crypto";
import { assertStagingTarget } from "./staging-target-guard.mjs";

const required = [
  "SUPABASE_URL",
  "SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "RAZORPAY_WEBHOOK_SECRET",
  "FIXMYSTAY_TEST_CAPTURE_RACE_BOOKING_ID",
  "FIXMYSTAY_TEST_CAPTURE_RACE_ORDER_A",
  "FIXMYSTAY_TEST_CAPTURE_RACE_ORDER_B",
  "FIXMYSTAY_TEST_CAPTURE_RACE_PAYMENT_A",
  "FIXMYSTAY_TEST_CAPTURE_RACE_PAYMENT_B",
  "FIXMYSTAY_TEST_CAPTURE_RACE_AMOUNT_PAISE",
  "FIXMYSTAY_TEST_ENVIRONMENT",
  "FIXMYSTAY_STAGING_PROJECT_REF",
  "FIXMYSTAY_PRODUCTION_PROJECT_REF",
];
const missing = required.filter((key) => !process.env[key]);
const enabled = missing.length === 0;

test("two signed concurrent captures for one booking produce one confirmation and one refund_required attempt", {
  skip: !enabled ? `Requires two pre-seeded isolated staging payment attempts. Missing: ${missing.join(", ")}` : false,
}, async () => {
  assertStagingTarget();
  const base = process.env.SUPABASE_URL.replace(/\/$/, "");
  const bookingId = process.env.FIXMYSTAY_TEST_CAPTURE_RACE_BOOKING_ID;
  const orderA = process.env.FIXMYSTAY_TEST_CAPTURE_RACE_ORDER_A;
  const orderB = process.env.FIXMYSTAY_TEST_CAPTURE_RACE_ORDER_B;
  const paymentA = process.env.FIXMYSTAY_TEST_CAPTURE_RACE_PAYMENT_A;
  const paymentB = process.env.FIXMYSTAY_TEST_CAPTURE_RACE_PAYMENT_B;
  const amount = Number(process.env.FIXMYSTAY_TEST_CAPTURE_RACE_AMOUNT_PAISE);
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  assert.match(bookingId, /^[0-9a-f-]{36}$/i);
  assert.match(orderA, /^order_[A-Za-z0-9]+$/);
  assert.match(orderB, /^order_[A-Za-z0-9]+$/);
  assert.notEqual(orderA, orderB);
  assert.match(paymentA, /^pay_[A-Za-z0-9]+$/);
  assert.match(paymentB, /^pay_[A-Za-z0-9]+$/);
  assert.notEqual(paymentA, paymentB);
  assert.ok(Number.isSafeInteger(amount) && amount > 0);

  const headers = {
    apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
  };
  const beforeResponse = await fetch(
    `${base}/rest/v1/payment_attempts?booking_id=eq.${encodeURIComponent(bookingId)}&provider_order_id=in.(${encodeURIComponent(orderA)},${encodeURIComponent(orderB)})&select=id,booking_id,provider_order_id,provider_payment_id,amount_paise,currency,status`,
    { headers, signal: AbortSignal.timeout(15000) },
  );
  assert.equal(beforeResponse.status, 200, "could not inspect staging payment attempts");
  const before = await beforeResponse.json();
  assert.equal(before.length, 2, "fixture must contain exactly two payment attempts for this booking");
  assert.ok(before.every((row) => row.booking_id === bookingId && Number(row.amount_paise) === amount && row.currency === "INR"));
  assert.ok(before.every((row) => row.provider_payment_id === null), "fixture attempts must not already be linked to a payment");
  assert.deepEqual(new Set(before.map((row) => row.status)), new Set(["created", "failed"]), "fixture must contain one created and one failed attempt to respect the one-created-attempt constraint");
  assert.deepEqual(new Set(before.map((row) => row.provider_order_id)), new Set([orderA, orderB]));
  const bookingBeforeResponse = await fetch(
    `${base}/rest/v1/bookings?id=eq.${encodeURIComponent(bookingId)}&select=id,status,hold_expires_at`,
    { headers, signal: AbortSignal.timeout(15000) },
  );
  assert.equal(bookingBeforeResponse.status, 200);
  const bookingBefore = await bookingBeforeResponse.json();
  assert.equal(bookingBefore.length, 1);
  assert.equal(bookingBefore[0].status, "hold", "race fixture booking must still be an active hold");
  assert.ok(Date.parse(bookingBefore[0].hold_expires_at) > Date.now(), "race fixture booking hold must not already be expired");

  const sendCapture = async (orderId, paymentId) => {
    const raw = JSON.stringify({
      event: "payment.captured",
      payload: { payment: { entity: {
        id: paymentId, order_id: orderId, amount, currency: "INR", status: "captured",
      } } },
    });
    const signature = createHmac("sha256", secret).update(raw).digest("hex");
    const response = await fetch(`${base}/functions/v1/razorpay-payments/webhook`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-razorpay-signature": signature },
      body: raw,
      signal: AbortSignal.timeout(30000),
    });
    return { status: response.status, body: await response.json().catch(() => ({})) };
  };
  const results = await Promise.all([
    sendCapture(orderA, paymentA),
    sendCapture(orderB, paymentB),
  ]);
  for (const result of results) {
    assert.equal(result.status, 200, `signed staging webhook failed: ${JSON.stringify(result.body)}`);
  }

  const afterResponse = await fetch(
    `${base}/rest/v1/payment_attempts?booking_id=eq.${encodeURIComponent(bookingId)}&provider_order_id=in.(${encodeURIComponent(orderA)},${encodeURIComponent(orderB)})&select=provider_order_id,provider_payment_id,status`,
    { headers, signal: AbortSignal.timeout(15000) },
  );
  assert.equal(afterResponse.status, 200, "could not verify reconciled payment attempts");
  const after = await afterResponse.json();
  assert.equal(after.length, 2);
  assert.equal(after.filter((row) => row.status === "captured").length, 1, "exactly one payment attempt must capture");
  assert.equal(after.filter((row) => row.status === "refund_required").length, 1, "the competing capture must require refund reconciliation");
  assert.equal(after.find((row) => row.provider_order_id === orderA)?.provider_payment_id, paymentA);
  assert.equal(after.find((row) => row.provider_order_id === orderB)?.provider_payment_id, paymentB);
  assert.ok(after.every((row) => row.provider_payment_id), "both captured provider payments must be recorded");

  const bookingResponse = await fetch(
    `${base}/rest/v1/bookings?id=eq.${encodeURIComponent(bookingId)}&select=id,status,payment_reference`,
    { headers, signal: AbortSignal.timeout(15000) },
  );
  assert.equal(bookingResponse.status, 200, "could not verify final booking state");
  const bookings = await bookingResponse.json();
  assert.equal(bookings.length, 1);
  assert.equal(bookings[0].status, "confirmed", "booking must be confirmed exactly once, not double-confirmed");
  const winningAttempt = after.find((row) => row.status === "captured");
  assert.ok(bookings[0].payment_reference, "booking must reference the winning payment");
  assert.equal(bookings[0].payment_reference, winningAttempt.provider_payment_id, "booking payment reference must match the sole captured attempt");
});
