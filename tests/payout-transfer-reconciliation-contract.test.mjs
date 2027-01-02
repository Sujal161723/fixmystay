import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);
const payoutGuard = await readFile(new URL("supabase/migrations/20270103030000_admin_payout_beneficiary_eligibility_gate.sql", root), "utf8");
const transfer = await readFile(new URL("supabase/migrations/20270103043000_snapshot_fund_account_on_payout_transfer_preparation.sql", root), "utf8");
const webhook = await readFile(new URL("supabase/migrations/20270103054000_handle_reversal_from_any_nonterminal_payout_state.sql", root), "utf8");
const hardened = await readFile(new URL("supabase/migrations/20270104020000_harden_razorpayx_payout_result_reconciliation.sql", root), "utf8");
const edge = await readFile(new URL("supabase/functions/razorpayx-payout-transfer/index.ts", root), "utf8");
const bank = await readFile(new URL("supabase/migrations/20270103010000_add_partner_payout_bank_profile_review.sql", root), "utf8");
const retry = await readFile(new URL("supabase/migrations/20270104030000_add_explicit_failed_payout_transfer_retry.sql", root), "utf8");

test("payout approval requires an approved bank profile and created RazorpayX fund account", () => {
  assert.match(payoutGuard, /verification_status='approved'/);
  assert.match(payoutGuard, /beneficiary_status='created'/);
  assert.match(payoutGuard, /razorpayx_fund_account_id is not null/);
  assert.match(payoutGuard, /admin_audit_logs/);
});

test("transfer preparation snapshots the verified fund account and stable reference", () => {
  assert.match(transfer, /fund_account_id/);
  assert.match(transfer, /reference_id/);
  assert.match(transfer, /v_b\.razorpayx_fund_account_id/);
  assert.match(transfer, /gen_random_uuid\(\)::text/);
  assert.match(transfer, /separately authorized retry workflow is required/i);
});

test("transfer dispatch requires Super Admin and uses database amount plus idempotency key", () => {
  assert.match(edge, /supabase\.auth\.getUser\(token\)/);
  assert.match(edge, /role","super_admin"/);
  assert.match(edge, /admin_prepare_hotel_payout_transfer/);
  assert.match(edge, /X-Payout-Idempotency/);
  assert.match(edge, /queue_if_low_balance:false/);
  assert.doesNotMatch(edge, /amount\s*:\s*Number\(body\./);
});

test("processed provider result without UTR remains processing, not paid", () => {
  assert.match(hardened, /if coalesce\(v_final_utr,v_op\.utr\) is not null then/);
  assert.match(hardened, /set status='paid'/);
  assert.match(hardened, /set status='processing'/);
  assert.match(hardened, /paid_by=v_op\.created_by/);
});

test("payout reconciliation rejects provider ID mismatch and ignores stale terminal updates", () => {
  assert.match(hardened, /provider payout ID mismatch/i);
  assert.match(hardened, /v_op\.status='reversed'/);
  assert.match(hardened, /v_op\.status='failed'/);
  assert.match(hardened, /v_op\.status='processed'/);
  assert.match(webhook, /v_op_status='reversed'/);
});

test("beneficiary gate applies at draft approval, not after provider transfer is underway", () => {
  assert.match(hardened, /old\.status='draft' and new\.status='approved'/);
  assert.match(hardened, /before update of status on public\.hotel_payouts/);
  assert.doesNotMatch(hardened, /new\.status in \('approved','processing','paid'\)/);
});

test("partner bank profile submission stores only account last four digits and validates IFSC", () => {
  assert.match(bank, /account_last4 text not null/);
  assert.match(bank, /\^\[A-Z\]\{4\}0\[A-Z0-9\]\{6\}\$/);
  assert.doesNotMatch(bank, /account_number text/i);
});

test("failed payout retry requires explicit Super Admin action and creates a fresh idempotency operation", () => {
  assert.match(retry, /admin_retry_hotel_payout_transfer/);
  assert.match(retry, /v_p\.status<>'failed'/);
  assert.match(retry, /v_previous\.status not in \('failed','reversed'\)/);
  assert.match(retry, /gen_random_uuid\(\)::text/);
  assert.match(retry, /repeated explicit retry request reuses/i);
  assert.match(retry, /hotel_payout_transfer_retry_prepared/);
  assert.match(edge, /body\.retry_failed\s*===\s*true/);
  assert.match(edge, /admin_retry_hotel_payout_transfer/);
});

const reversalRecovery = await readFile(
  new URL("supabase/migrations/20270104110000_reopen_refund_recovery_after_payout_reversal.sql", root),
  "utf8",
);

test("a reversed paid payout reopens its refund recovery for reassignment", () => {
  assert.match(reversalRecovery, /new\.status='paid'[\s\S]*?set status='collected'/i);
  assert.match(reversalRecovery, /old\.status='paid' and new\.status='failed'[\s\S]*?set status='attached'/i);
  assert.match(reversalRecovery, /where target_payout_id=new\.id and status='collected'/i);
  assert.match(reversalRecovery, /where target_payout_id=new\.id and status='attached'/i);
});

const payoutRefundLedger = await readFile(
  new URL("supabase/migrations/20270104120000_calculate_payouts_from_actual_refund_ledger.sql", root),
  "utf8",
);

test("payout calculation deducts actual refund-ledger amounts and aggregates payment attempts per booking", () => {
  assert.match(payoutRefundLedger, /from public\.razorpay_refund_ledger rl[\s\S]*?sum\(rl\.amount_paise\)/i);
  assert.match(payoutRefundLedger, /when coalesce\(pr\.refund_count,0\)>0 then pr\.refund_paise/i);
  assert.match(payoutRefundLedger, /round\(greatest\(gross_paise-refund_paise,0\)::numeric\*v_commission_bps\/10000\)/i);
  assert.match(payoutRefundLedger, /group by b\.id/i);
  assert.match(payoutRefundLedger, /on conflict\(payout_id,booking_id\) do nothing/i);
  assert.match(payoutRefundLedger, /refund_basis','razorpay_refund_ledger'/i);
});

const payoutAmountSnapshot = await readFile(
  new URL("supabase/migrations/20270104130000_freeze_approved_payout_amount_snapshot.sql", root),
  "utf8",
);

test("approved payout calculation inputs and net amount are immutable", () => {
  assert.match(payoutAmountSnapshot, /add column if not exists approved_net_payable_paise/i);
  assert.match(payoutAmountSnapshot, /old\.status<>'draft'[\s\S]*?new\.net_payable_paise is distinct from old\.net_payable_paise/i);
  assert.match(payoutAmountSnapshot, /Approved payout calculation is immutable/i);
  assert.match(payoutAmountSnapshot, /approved_net_payable_paise=net_payable_paise/i);
});

test("initial transfer and retry use the approved amount snapshot and reject mismatches", () => {
  assert.match(payoutAmountSnapshot, /v_p\.approved_net_payable_paise is null/i);
  assert.match(payoutAmountSnapshot, /v_op\.amount_paise<>v_p\.approved_net_payable_paise/i);
  assert.match(payoutAmountSnapshot, /v_previous\.amount_paise<>v_p\.approved_net_payable_paise/i);
  assert.match(payoutAmountSnapshot, /v_p\.approved_net_payable_paise,gen_random_uuid\(\)::text/i);
});

test("payout booking items cannot be changed after payout approval", () => {
  assert.match(payoutAmountSnapshot, /guard_hotel_payout_item_mutations/i);
  assert.match(payoutAmountSnapshot, /before insert or update or delete on public\.hotel_payout_items/i);
  assert.match(payoutAmountSnapshot, /where id=v_old_payout_id and status='draft'[\s\S]*?for update/i);
  assert.match(payoutAmountSnapshot, /where id=v_new_payout_id and status='draft'[\s\S]*?for update/i);
  assert.match(payoutAmountSnapshot, /Booking items of an approved or settled payout are immutable/i);
});

const payoutWebhookIdentity = await readFile(
  new URL("supabase/migrations/20270104140000_validate_razorpayx_payout_webhook_identity.sql", root),
  "utf8",
);
const payoutWebhookEdge = await readFile(
  new URL("supabase/functions/razorpayx-payout-webhook/index.ts", root),
  "utf8",
);

test("RazorpayX webhook must match immutable reference and provider payout identity", () => {
  assert.match(payoutWebhookIdentity, /where reference_id=v_reference_id/i);
  assert.match(payoutWebhookIdentity, /where provider_payout_id=v_provider_id/i);
  assert.match(payoutWebhookIdentity, /Provider payout ID mismatch/i);
  assert.match(payoutWebhookIdentity, /Merchant reference mismatch/i);
});

test("RazorpayX webhook validates amount, currency and beneficiary before settlement", () => {
  assert.match(payoutWebhookIdentity, /v_amount<>v_op\.amount_paise/i);
  assert.match(payoutWebhookIdentity, /v_currency<>upper\(v_op\.currency\)/i);
  assert.match(payoutWebhookIdentity, /v_fund_account_id<>v_op\.fund_account_id/i);
  assert.match(payoutWebhookIdentity, /amount missing or does not match transfer snapshot/i);
  assert.match(payoutWebhookEdge, /"currency", "fund_account_id"/);
});

test("RazorpayX webhook retains event idempotency and ignores stale state regressions", () => {
  assert.match(payoutWebhookIdentity, /on conflict\(event_id\) do nothing/i);
  assert.match(payoutWebhookIdentity, /v_existing_status not in \('unmatched','rejected','received'\)/i);
  assert.match(payoutWebhookIdentity, /v_op\.status='reversed'/i);
  assert.match(payoutWebhookIdentity, /v_op\.status='processed'/i);
  assert.match(payoutWebhookIdentity, /'stale_ignored'/i);
});

test("numeric Razorpay webhook amount is normalized before strict database comparison", () => {
  assert.match(payoutWebhookEdge, /typeof entity\.amount === "number"/);
  assert.match(payoutWebhookEdge, /Number\.isSafeInteger\(entity\.amount\)/);
  assert.match(payoutWebhookEdge, /safeEntity\.amount = String\(entity\.amount\)/);
});

const refundRecoveryReassign = await readFile(
  new URL("supabase/migrations/20270104150000_reassign_refund_recovery_without_mutating_failed_payout.sql", root),
  "utf8",
);

test("refund recovery reassignment leaves the failed payout's immutable snapshot untouched", () => {
  assert.match(refundRecoveryReassign, /v_old\.status<>'failed'/i);
  assert.match(refundRecoveryReassign, /v_new\.status<>'draft'/i);
  assert.match(refundRecoveryReassign, /set adjustment_paise=adjustment_paise-v_adjustment\.refund_amount_paise/i);
  assert.doesNotMatch(refundRecoveryReassign, /set adjustment_paise=adjustment_paise\+v_adjustment\.refund_amount_paise/i);
  assert.match(refundRecoveryReassign, /old_failed_payout_unchanged',true/i);
  assert.match(refundRecoveryReassign, /Only an attached, uncollected recovery can be reassigned/i);
});

test("refund recovery reassignment remains Super Admin-only and serializes adjustment and payouts", () => {
  assert.match(refundRecoveryReassign, /role='super_admin' and ur\.hotel_id is null/i);
  assert.match(refundRecoveryReassign, /where id=p_adjustment_id for update/i);
  assert.match(refundRecoveryReassign, /where id=v_adjustment\.target_payout_id for update/i);
  assert.match(refundRecoveryReassign, /where id=p_new_target_payout_id for update/i);
  assert.match(refundRecoveryReassign, /grant execute on function public\.admin_reassign_failed_refund_recovery\(uuid,uuid\) to authenticated/i);
});

const payoutPeriodGuard = await readFile(
  new URL("supabase/migrations/20270104170000_prevent_overlapping_hotel_payout_periods.sql", root),
  "utf8",
);

test("a hotel cannot have overlapping payout periods that could double-settle bookings", () => {
  assert.match(payoutPeriodGuard, /daterange\(a\.period_start, a\.period_end \+ 1, '\[\)'\)/i);
  assert.match(payoutPeriodGuard, /hotel_payouts_no_overlapping_hotel_periods/i);
  assert.match(payoutPeriodGuard, /extensions\.gist_uuid_ops with =/i);
  assert.match(payoutPeriodGuard, /Overlapping hotel payout periods exist/i);
});


test("RazorpayX webhook rejects missing beneficiary identity even when payout amount and currency match", () => {
  assert.match(payoutWebhookIdentity, /v_fund_account_id is null or v_op\.fund_account_id is null/i);
  assert.match(payoutWebhookIdentity, /Provider fund account is missing or does not match transfer snapshot/i);
  assert.match(payoutWebhookIdentity, /return query select 'fund_account_mismatch'/i);
});
