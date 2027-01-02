# FixMyStay — Staging Migration Replay Plan

Last updated: 2 January 2027

## Current state

- Production project is active and must remain unchanged during this plan.
- Supabase reports no staging branches for the production project.
- A dedicated staging project and disposable customer/hotel fixtures have not yet been verified.
- The production migration ledger contains 170 rows; the repository currently contains 167 SQL migration files.
- The migration reconciliation report records 16 legacy filename/name mappings and 20 historical ledger names without same-name source files.
- The 17 files below are candidates newer than the latest observed production ledger version, not an instruction to apply them immediately.

## Non-negotiable safety gates

1. Create or identify a dedicated staging Supabase project. Its project ref must differ from production.
2. Confirm the staging project is disposable and has no customer/payment data that must be retained.
3. Never copy production service-role keys, Razorpay live secrets, customer tokens, or real payment data into staging.
4. Take and verify a production backup before any future production migration. This plan itself performs no backup or DDL.
5. Reconcile the 20 historical source gaps and 16 alias mappings against the live catalog and migration ledger before attempting a full replay.
6. Review every migration for external dependencies, destructive statements, function signature changes, ACL changes, and data backfills.
7. Apply migrations only to staging first. Do not use `supabase migration repair` or mark versions applied merely to make the ledger look consistent.
8. Production rollout requires a separate explicit approval after staging evidence is reviewed.

## Candidate pending migrations — chronological order

These are the 17 files identified as newer than the latest observed production ledger version. Their exact dependencies and signatures must be reviewed before execution.

1. `20270102120000_add_notification_dedupe_key.sql`
2. `20270102130001_fix_commission_invoice_tax_rounding.sql`
3. `20270102140000_harden_commission_credit_note_refund_reconciliation.sql`
4. `20270102150001_guard_stale_failed_refund_webhooks.sql`
5. `20270102160000_ignore_late_webhooks_from_retried_refunds.sql`
6. `20270104000000_distinguish_customer_and_staff_support_replies.sql`
7. `20270104010000_audit_partner_room_inventory_blocks.sql`
8. `20270104020000_harden_razorpayx_payout_result_reconciliation.sql`
9. `20270104030000_add_explicit_failed_payout_transfer_retry.sql`
10. `20270104040000_enable_scoped_realtime_for_support_and_finance.sql`
11. `20270104110000_reopen_refund_recovery_after_payout_reversal.sql`
12. `20270104120000_calculate_payouts_from_actual_refund_ledger.sql`
13. `20270104130000_freeze_approved_payout_amount_snapshot.sql`
14. `20270104140000_validate_razorpayx_payout_webhook_identity.sql`
15. `20270104150000_reassign_refund_recovery_without_mutating_failed_payout.sql`
16. `20270104160000_bind_duplicate_refund_ids_to_original_payment.sql`
17. `20270104170000_prevent_overlapping_hotel_payout_periods.sql`

Important: chronological order is only the initial candidate order. A migration dependency review may require reordering or holding an individual migration. Do not apply this list as a blind batch.

## Preflight per migration

For each candidate file:

- Confirm its referenced tables, columns, enum values, functions, indexes, extensions and roles exist at that point in the staging replay.
- Confirm function signatures match exactly, including overloads and default arguments.
- Compare existing live function bodies before replacement; retain an exported copy of the pre-change definition in the review evidence.
- Inspect all `DROP`, `TRUNCATE`, `DELETE`, `UPDATE`, `ALTER TABLE`, `CREATE INDEX`, `GRANT`, and `REVOKE` statements.
- Check whether the migration is transactional and whether it is safe to retry after partial failure.
- Check row counts and data invariants before and after any backfill.
- Confirm no production project ref or live payment credentials are present in the staging environment.

## Required staging validation

After staging replay, run:

1. Full SQL migration replay and migration-ledger consistency check.
2. Function/trigger/constraint/index/RLS/policy/publication catalog snapshot comparison.
3. Refund tests: retry attempts, duplicate provider refund IDs, late failed events, partial refund reconciliation and stale webhook delivery.
4. Payout tests: refund-ledger calculation, approved amount immutability, overlapping periods, payout failure/retry, reversal recovery and reassignment.
5. RazorpayX webhook identity/amount/currency/fund-account mismatch tests.
6. GST invoice and credit-note rounding/concurrency tests.
7. Partner inventory audit and scoped Realtime subscription tests.
8. Existing booking-hold and Razorpay checkout concurrency tests.
9. Full CI and customer/partner/admin portal smoke tests.

A green CI run without staging credentials does not mean staging integration tests passed. A skipped staging test is not evidence.

## Rollback and recovery approach

- For a disposable staging database, restore/recreate the staging project from its known baseline if a migration fails. Do not improvise reverse SQL for financial or security migrations.
- For any migration that changes finance records or webhook semantics, document the forward-fix strategy and the exact point at which the new function becomes active.
- Preserve pre-migration function definitions, schema snapshots, sanitized test output and CI run links.
- Do not use a generic rollback script for ledger, payment, refund, payout, invoice or credit-note data.

## Current blockers and next action

The first blocker is the absence of a verified staging project. The production project's branch list returned no branches. The next human setup action is to provision a separate staging Supabase project and configure only staging-safe secrets in a protected environment. Do not send credentials in chat.

Until that staging project exists, the safe work is static SQL review and repository CI. No production migration, Edge Function deployment, data mutation or payment action is authorized by this plan.
