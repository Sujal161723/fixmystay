import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const page = await readFile(new URL("../app/admin/razorpay-order-claims/page.tsx", import.meta.url), "utf8");
const actions = await readFile(new URL("../app/admin/razorpay-order-claims/claim-actions.tsx", import.meta.url), "utf8");
const serverAction = await readFile(new URL("../app/actions/admin-razorpay-order-claims.ts", import.meta.url), "utf8");
const edge = await readFile(new URL("../supabase/functions/razorpay-order-claim-recovery/index.ts", import.meta.url), "utf8");
const recoveryMigration = await readFile(new URL("../supabase/migrations/20270101223000_atomic_razorpay_claim_recovery_actions.sql", import.meta.url), "utf8");
const cooldownMigration = await readFile(new URL("../supabase/migrations/20270101230000_increase_razorpay_claim_recovery_cooldown.sql", import.meta.url), "utf8");

test("claim recovery page is restricted to global Super Admin and uses live RPC data", () => {
  assert.match(page, /\.eq\("role", "super_admin"\)/);
  assert.match(page, /\.is\("hotel_id", null\)/);
  assert.match(page, /rpc\("admin_list_stuck_razorpay_order_claims"\)/);
  assert.match(page, /Claims requiring investigation/);
  assert.match(page, /No stuck Razorpay order claims/);
});

test("claim recovery UI exposes inspection and separately confirmed safe-release actions", () => {
  assert.match(actions, /run\("inspect"\)/);
  assert.match(actions, /run\("release_if_absent"\)/);
  assert.match(actions, /disabled=\{pending\}/);
  assert.match(page, /claim is never released until a fresh Razorpay receipt lookup returns no matching order/);
});

test("server action verifies Super Admin before invoking the recovery function", () => {
  assert.match(serverAction, /supabase\.auth\.getClaims\(\)/);
  assert.match(serverAction, /\.eq\("role", "super_admin"\)/);
  assert.match(serverAction, /\.is\("hotel_id", null\)/);
  assert.match(serverAction, /functions\.invoke\("razorpay-order-claim-recovery"/);
  assert.match(serverAction, /revalidatePath\("\/admin\/razorpay-order-claims"\)/);
});

test("provider recovery validates identity, amount, currency and booking metadata", () => {
  assert.match(edge, /auth\.getUser\(token\)/);
  assert.match(edge, /admin_list_stuck_razorpay_order_claims/);
  assert.match(edge, /order\.amount === Number\(booking\.total_amount_paise\)/);
  assert.match(edge, /String\(order\.currency\).*String\(booking\.currency\)/);
  assert.match(edge, /record\(order\.notes\)\.booking_id === booking\.id/);
  assert.match(edge, /record\(order\.notes\)\.customer_user_id === claim\.customer_user_id/);
  assert.match(edge, /receiptMatches\.length > 1/);
});

test("claim release requires a second provider lookup and records an audit event", () => {
  assert.match(edge, /secondResponse = await fetch\(providerUrl/);
  assert.match(edge, /service_release_razorpay_order_claim/);
  assert.match(edge, /The release button performs a fresh provider lookup immediately before deleting the claim/);
  assert.match(cooldownMigration, /where c\.created_at <= now\(\) - interval '10 minutes'/);
  assert.match(recoveryMigration, /service_release_razorpay_order_claim/);
  assert.match(recoveryMigration, /'claim_released'/);
});

test("paid provider orders require a matching captured payment before reconciliation", () => {
  assert.match(edge, /payment\.status === "captured"/);
  assert.match(edge, /Provider order is paid but no matching captured payment/);
  assert.match(edge, /webhook_confirm_razorpay_payment/);
});
