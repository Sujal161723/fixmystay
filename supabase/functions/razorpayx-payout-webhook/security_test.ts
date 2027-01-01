import { assertEquals } from "jsr:@std/assert";
import { verifyRazorpayWebhookSignature } from "../_shared/razorpayx_webhook.ts";

async function sign(body: Uint8Array, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const bodyBuffer = new Uint8Array(body).buffer as ArrayBuffer;
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, bodyBuffer));
  return Array.from(signature, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

Deno.test("accepts a valid HMAC-SHA256 signature over raw webhook bytes", async () => {
  const body = new TextEncoder().encode('{"event":"payout.processed"}');
  const secret = "test-webhook-secret";
  assertEquals(await verifyRazorpayWebhookSignature(body, await sign(body, secret), secret), true);
});

Deno.test("rejects a modified body", async () => {
  const original = new TextEncoder().encode('{"event":"payout.processed"}');
  const changed = new TextEncoder().encode('{"event":"payout.failed"}');
  const secret = "test-webhook-secret";
  assertEquals(await verifyRazorpayWebhookSignature(changed, await sign(original, secret), secret), false);
});

Deno.test("rejects malformed signatures and wrong secrets", async () => {
  const body = new TextEncoder().encode("{}");
  const secret = "test-webhook-secret";
  const signature = await sign(body, secret);
  assertEquals(await verifyRazorpayWebhookSignature(body, "not-a-signature", secret), false);
  assertEquals(await verifyRazorpayWebhookSignature(body, signature, "wrong-secret"), false);
});
