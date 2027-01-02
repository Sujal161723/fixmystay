# FixMyStay Finance Migration Drift Audit — 2 January 2027

## Scope
Read-only comparison of the live Supabase production schema and the repository's payout/refund recovery migrations. No SQL, migration, Edge Function, payment, or payout changes were applied to production.

## CI
- Run #968 passed: https://github.com/Sujal161723/fixmystay/actions/runs/53274941166
- Run #969 was still running at the time of this audit: https://github.com/Sujal161723/fixmystay/actions/runs/53274950103

## Production migration history
The latest migration recorded in `supabase_migrations.schema_migrations` was `20270102080327` (`atomic_notification_email_claims`). No migrations from the 4 January payout/refund hardening batch were recorded as applied.

## Verified live drift and launch impact

### 1. Payout generator is older than the repository version
Live `admin_generate_hotel_payouts(date,date)` calculates refunds from `payment_attempts.status='refunded'` and uses payment-attempt rows directly. The repository migration `20270104120000_calculate_payouts_from_actual_refund_ledger.sql` instead calculates confirmed refund amounts from `razorpay_refund_ledger` and aggregates multiple payment attempts per booking before creating one payout item.

**Risk:** partial refunds may be treated as full refunds when the payment status is `refunded`; repeated payment attempts for one booking may also cause payout header/line-item aggregation inconsistencies.

### 2. Failed-payout recovery reassignment is older in production
Live `admin_reassign_failed_refund_recovery(uuid,uuid)` still adds the adjustment back to the failed payout and subtracts it from the new payout. Repository migration `20270104150000_reassign_refund_recovery_without_mutating_failed_payout.sql` intentionally leaves the failed payout unchanged and moves the uncollected recovery only onto a future draft payout.

**Risk:** the live implementation can mutate a failed payout's historical amount after its settlement attempt.

### 3. Payout reversal does not reopen recovery in production
Live `sync_refund_recovery_on_payout_settlement()` only marks attached recoveries collected on paid settlement. It does not reopen collected recoveries when a paid payout later transitions to failed/reversed. Repository migration `20270104110000_reopen_refund_recovery_after_payout_reversal.sql` adds that transition.

**Risk:** a reversed transfer can leave a refund recovery marked collected even though the deduction was not actually collected.

### 4. Payout period overlap
A read-only overlap query returned zero overlapping payout-period pairs. Repository migration `20270104170000_prevent_overlapping_hotel_payout_periods.sql` adds a GiST exclusion constraint to prevent future overlaps, including concurrent inserts. The constraint is not yet recorded as applied in production.

## Current production data
The earlier live audit found no hotel payouts, payout items, refund operations, refund ledger entries, or refund recovery adjustments. This means no real settlement/refund history currently exists to validate end-to-end financial behavior.

## Required before enabling live payouts
1. Review and apply the finance migrations in a staging project first, in dependency order.
2. Run the staging booking/refund/payout tests with test-mode payment providers.
3. Verify partial refund, multiple payment attempts per booking, paid-to-reversed recovery reopening, and reassignment to a future draft payout.
4. Compare payout header totals with the sum of payout items and refund ledger totals.
5. Obtain finance/tax sign-off and explicit production migration approval.

## Decision
**Do not enable live partner payouts yet.** The repository contains the newer protections, but production still has older payout/refund functions. This audit is documentation only and does not authorize production deployment.
