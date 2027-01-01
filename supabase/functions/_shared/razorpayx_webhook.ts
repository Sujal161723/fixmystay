export async function verifyRazorpayWebhookSignature(
  rawBody: Uint8Array,
  receivedSignature: string,
  secret: string,
): Promise<boolean> {
  if (!secret || !/^[a-f0-9]{64}$/i.test(receivedSignature)) return false;
  const signature = new Uint8Array(receivedSignature.match(/.{2}/g)!.map((byte) => Number.parseInt(byte, 16)));
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const signatureBuffer = new Uint8Array(signature).buffer as ArrayBuffer;
  const bodyBuffer = new Uint8Array(rawBody).buffer as ArrayBuffer;
  return await crypto.subtle.verify("HMAC", key, signatureBuffer, bodyBuffer);
}
