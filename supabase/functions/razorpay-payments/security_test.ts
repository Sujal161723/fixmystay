import { hmacSha256, safeEqual, isValidPaymentEvent, isValidProcessedRefund } from "./security.ts";

function assertEquals(actual: unknown, expected: unknown) {
  if (actual !== expected) throw new Error("Expected " + String(expected) + ", received " + String(actual));
}

Deno.test("Razorpay HMAC matches SHA-256 signature", async () => {
  assertEquals(
    await hmacSha256("secret", "order_123|pay_456"),
    "18bfc0baafae8f6367711ee362f2201aaa3654274683100e5367bb9a2bd29cbe",
  );
});

Deno.test("signature comparison rejects changed and differently sized values", () => {
  assertEquals(safeEqual("abcdef", "abcdef"), true);
  assertEquals(safeEqual("abcdef", "abcdeg"), false);
  assertEquals(safeEqual("abc", "abcd"), false);
});

Deno.test("captured and failed payment event payloads are validated", () => {
  assertEquals(isValidPaymentEvent("payment.captured", {
    order_id: "order_123", id: "pay_456", status: "captured", amount: 25000, currency: "INR",
  }), true);
  assertEquals(isValidPaymentEvent("payment.failed", {
    order_id: "order_123", id: "pay_456", status: "failed", amount: 25000, currency: "INR",
  }), true);
  assertEquals(isValidPaymentEvent("payment.captured", {
    order_id: "order_123", id: "pay_456", status: "failed", amount: 25000, currency: "INR",
  }), false);
  assertEquals(isValidPaymentEvent("payment.captured", {
    order_id: "order_123", id: "pay_456", status: "captured", amount: "25000", currency: "INR",
  }), false);
  assertEquals(isValidPaymentEvent("payment.captured", {
    order_id: "order_123", id: "pay_456", status: "captured", amount: 0, currency: "INR",
  }), false);
  assertEquals(isValidPaymentEvent("payment.captured", {
    order_id: "order_123", id: "pay_456", status: "captured", amount: 25000, currency: "USD",
  }), false);
  assertEquals(isValidPaymentEvent("payment.captured", {
    order_id: " ", id: "pay_456", status: "captured", amount: 25000, currency: "INR",
  }), false);
});

Deno.test("only processed refunds with complete identifiers and integer amount pass", () => {
  assertEquals(isValidProcessedRefund({
    payment_id: "pay_456", id: "rfnd_123", status: "processed", amount: 25000,
  }), true);
  assertEquals(isValidProcessedRefund({
    payment_id: "pay_456", id: "rfnd_123", status: "pending", amount: 25000,
  }), false);
  assertEquals(isValidProcessedRefund({
    payment_id: "pay_456", id: "rfnd_123", status: "processed", amount: 25000.5,
  }), false);
  assertEquals(isValidProcessedRefund({
    payment_id: "pay_456", id: "rfnd_123", status: "processed", amount: 0,
  }), false);
  assertEquals(isValidProcessedRefund({
    payment_id: "pay_456", id: "rfnd_123", status: "processed", amount: Number.MAX_SAFE_INTEGER + 1,
  }), false);
});
