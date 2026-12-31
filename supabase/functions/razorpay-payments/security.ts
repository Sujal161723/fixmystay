export function hex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function hmacSha256(secret: string, value: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value)));
}

export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function isValidPaymentEvent(
  event: string,
  payment: { order_id?: unknown; id?: unknown; status?: unknown; amount?: unknown; currency?: unknown } | null,
): boolean {
  if (!payment || typeof payment.order_id !== "string" || !payment.order_id.trim() ||
      typeof payment.id !== "string" || !payment.id.trim()) return false;
  const expected = event === "payment.captured" ? "captured" : event === "payment.failed" ? "failed" : null;
  return expected !== null &&
    payment.status === expected &&
    typeof payment.order_id === "string" &&
    typeof payment.id === "string" &&
    Number.isSafeInteger(payment.amount) &&
    (payment.amount as number) > 0 &&
    typeof payment.currency === "string" &&
    payment.currency === "INR";
}

export function isValidProcessedRefund(
  refund: { payment_id?: unknown; id?: unknown; status?: unknown; amount?: unknown } | null,
): boolean {
  return !!refund &&
    typeof refund.payment_id === "string" &&
    !!refund.payment_id &&
    typeof refund.id === "string" &&
    !!refund.id &&
    refund.status === "processed" &&
    Number.isSafeInteger(refund.amount) &&
    (refund.amount as number) > 0;
}
