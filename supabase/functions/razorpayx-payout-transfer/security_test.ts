import { assert, assertStringIncludes, assertNotMatch } from "jsr:@std/assert@1";

const source = await Deno.readTextFile(new URL("./index.ts", import.meta.url));

Deno.test("payout transfer rejects incomplete provider configuration before dispatch", () => {
  assertStringIncludes(source, 'if(!keyId||!keySecret||!debitAccount||!supabaseUrl||!anonKey)');
  assertStringIncludes(source, 'return reply({error:"RazorpayX payout configuration is incomplete."},503)');
});

Deno.test("payout transfer authenticates a user and requires Super Admin", () => {
  assertStringIncludes(source, "supabase.auth.getUser(token)");
  assertStringIncludes(source, '.eq("role","super_admin")');
  assertStringIncludes(source, 'return reply({error:"Super Admin access required."},403)');
});

Deno.test("payout amount and beneficiary are taken from the guarded database preparation RPC", () => {
  assertStringIncludes(source, 'const rpcName = retryFailed ? "admin_retry_hotel_payout_transfer" : "admin_prepare_hotel_payout_transfer"');
  assertStringIncludes(source, 'supabase.rpc(rpcName,{p_payout_id:payoutId})');
  assertStringIncludes(source, "fund_account_id:op.fund_account_id");
  assertStringIncludes(source, "const amount=Number(op.amount_paise)");
  assertStringIncludes(source, "if(!Number.isSafeInteger(amount)||amount<=0)");
  assertNotMatch(source, /amount\s*:\s*Number\(body\./);
});

Deno.test("provider request uses a stable idempotency key and never queues on low balance", () => {
  assertStringIncludes(source, '"X-Payout-Idempotency":op.idempotency_key');
  assertStringIncludes(source, "queue_if_low_balance:false");
});

Deno.test("provider result is recorded through the guarded audit RPC", () => {
  assertStringIncludes(source, 'supabase.rpc("admin_record_hotel_payout_transfer_result"');
  assertStringIncludes(source, 'provider_status:providerStatus');
});

Deno.test("payout transfer does not embed or request a service-role key", () => {
  assertNotMatch(source, /SUPABASE_SERVICE_ROLE_KEY|service_role/i);
});
