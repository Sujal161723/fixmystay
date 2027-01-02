# FixMyStay Production Migration-History Reconciliation — 2 January 2027

## Status: BLOCKED — do not run `supabase db push`

A read-only comparison was performed between the migration history returned by the connected production Supabase project and the migration filenames on GitHub `main` after the duplicate-version repair.

No SQL, DDL, migration, Edge Function, or production data was changed.

## Observed counts

| Check | Result |
|---|---:|
| Migration files in repository | 167 |
| Migration-history rows in production | 170 |
| Numeric version prefixes present in both | 10 |
| Repository migrations with a matching production migration name (normalizing embedded timestamp prefixes) | 144 |
| Same-name candidate pairs whose numeric versions differ | 134 |
| Repository version prefixes absent from production history | 157 |
| Production history versions absent from repository filenames | 160 |
| Repository migration names with no exact name match in production history | 33 |

The production history's latest version is `20270102080327` (`atomic_notification_email_claims`). A normalized name comparison identifies 144 candidate correspondences; 134 have different repository and production version IDs. These are candidate correspondences only; matching names do not prove that the SQL bodies are identical. There are 23 repository migration filenames and 26 production history names with no normalized name match. A machine-readable candidate map is stored at `docs/production-migration-name-candidates-2027-01-02.json`.

## Interpretation

The repository filename prefixes and production migration-history versions are substantially different. Therefore, a simple filename comparison cannot reliably tell which repository SQL files are already represented in the production schema.

This does **not** prove that 157 files are unapplied, nor that 160 production migrations are missing from GitHub. It proves that the two migration histories cannot currently be reconciled by version prefix alone.

Several older repository migrations appear to have different version prefixes and/or names from corresponding production history entries. The available read-only migration-history list does not contain SQL checksums or source file contents, so matching by approximate name would be unsafe.

## Required safe resolution

1. Freeze migration deployment. Do not run `supabase db push` or manually mark migrations applied.
2. Export the full production migration history and compare it with the repository's Git history and prior deployed migration artifacts.
3. For each version/name mismatch, establish whether the SQL is identical, functionally equivalent, or genuinely absent. Use Git commit history and schema evidence; do not infer from similar names.
4. Identify repository migrations already applied under older/different production version IDs. Preserve an auditable mapping.
5. Identify production migration entries whose source SQL is absent from the current repository and recover the exact historical SQL from the deployment commit/artifact if possible.
6. Only after a reviewed mapping exists, test the reconciled migration directory on a disposable staging project. Confirm schema parity and migration-history parity.
7. Obtain explicit approval before any production history repair or migration.

## Security audit context

The Supabase issue scan currently reports:
- 1 anonymous-callable SECURITY DEFINER function: `public_search_available_rooms`. This is an intentional public read-only availability search endpoint; retain it unless an equivalent public search path is implemented and verified.
- 91 authenticated-callable SECURITY DEFINER functions. This is a review queue, not proof of 91 vulnerabilities. Review each function's role/ownership checks and data exposure before changing grants.
- Leaked-password protection disabled. This is a dashboard-level Auth setting and remains a manual security task.
- Multiple permissive RLS policy warnings. Review for redundant policy evaluation; do not bulk-delete policies because multiple policies can encode separate customer, partner, support, and Super Admin access paths.

## CI and regression-test repair

- CI #976 failed in portal smoke tests because two contract tests still referenced the old filenames of migrations that had been renamed to resolve duplicate versions. The production build and earlier validation stages passed; the failing tests could not read the renamed migration files.
- Updated the stale references in `tests/cancellation-refund-workflow-contract.test.mjs` and `tests/finance-document-contract.test.mjs`.
- Added a regression check to `tests/migration-order-contract.test.mjs` that scans test files and fails when a referenced migration filename does not exist.
- CI #977 was in progress and CI #980 was pending at the time of this update. Check the latest run before treating the repair as passed.
- Earlier CI #972, #971, #970, #969 and #968 passed.

## Safety

No production migrations were applied and no deployment was attempted. The current production database remains unchanged by this audit.


## Follow-up source-history review

A follow-up review recovered the GitHub source for all six repository-side historical candidates:

- Four older migrations from commit `2cb024bf02219cf9bc2d5440fbb1d0410b8ce622` have semantically similar production ledger names, but the production SQL bodies were not available to compare. They remain unverified candidates.
- Two migration files were renamed in the repository from version suffix `...13000` / `...12000` to `...13001` / `...12001`. Their Git blob SHA values are unchanged across the rename:
  - support ticket messages: `9a48caa29d146aa516b70aacc65f0d9697c0f835`
  - admin hotel payout generation: `b7dce974eeb65802abb44c7affa7557d1b75f84f`
  This proves only that the repository rename did not change the file content. It does not prove equivalence to the differently named production ledger entries.
- The production migration ledger exposes version/name metadata in the inspected result, not the SQL bodies or checksums. Exact production SQL equivalence therefore remains unverified.
- Exact commit-message searches did not recover source commits for the remaining production-only migration names. This is not proof that the SQL never existed in Git history; it means the current source recovery method did not locate it.

The detailed evidence is recorded in `docs/production-migration-name-candidates-2027-01-02.json`. No production migration was applied, reverted, or marked as applied.


## Live SQL drift verification (read-only)

The production function definitions were inspected directly with read-only catalog queries and compared against the four current repository migrations below. Production's latest migration-ledger version remains `20270102080327`; these repository migrations have `20270104...` versions and are not recorded in that ledger.

| Function | Current production definition | Repository migration | Confirmed difference |
|---|---|---|---|
| `sync_refund_recovery_on_payout_settlement()` | Only marks attached recovery as collected when payout becomes paid | `20270104110000_reopen_refund_recovery_after_payout_reversal.sql` | Production does not reopen collected recovery when a paid payout is later reversed to failed. |
| `admin_reassign_failed_refund_recovery(uuid,uuid)` | Adds the adjustment back to the failed old payout before deducting it from the new draft | `20270104150000_reassign_refund_recovery_without_mutating_failed_payout.sql` | Production mutates the failed payout's historical amount; repository migration removes that mutation and adds a positive-net guard. |
| `razorpayx_process_payout_webhook(text,text,jsonb)` | Resolves by reference or provider ID and validates provider payout ID only | `20270104140000_validate_razorpayx_payout_webhook_identity.sql` | Production does not validate the provider amount, currency, merchant reference and fund-account identity against the transfer snapshot before state changes. |
| `webhook_mark_razorpay_refund_processed(text,text,bigint,text)` | Duplicate refund ID is accepted when amount matches; does not bind it to same refund operation and payment attempt | `20270104160000_bind_duplicate_refund_ids_to_original_payment.sql` | Repository migration additionally checks the existing refund ledger row's refund_operation_id and payment_attempt_id. |

Schema prerequisite check: production has `hotel_payout_transfer_operations.amount_paise`, `currency`, and `fund_account_id`; `hotel_payouts.net_payable_paise` and `adjustment_paise`; and refund-ledger operation/payment foreign-key columns. This confirms those referenced columns exist, but is not a substitute for testing each migration against a disposable staging database.

### Release implication

These are confirmed function-definition differences, not merely filename mismatches. The live production database still contains the older behaviors above. They should be treated as high-priority finance/payment integrity drift. Do not apply these migrations directly to production until migration history reconciliation, staging replay, regression tests, and explicit release approval are complete. No production data or schema was changed during this inspection.


## Legacy refund webhook overload privilege review (read-only)

A direct production catalog and privilege check confirmed that both overloads still exist:

- Legacy 3-argument overload: `webhook_mark_razorpay_refund_processed(text,text,bigint)`
  - SECURITY DEFINER, owned by `postgres`.
  - EXECUTE is not granted to `anon`, `authenticated`, or `service_role`.
  - No catalog dependency rows were found for this overload in the inspected relation dependency query.
- Current 4-argument overload: `webhook_mark_razorpay_refund_processed(text,text,bigint,text)`
  - SECURITY DEFINER, owned by `postgres`.
  - EXECUTE is granted to `service_role` only among the three checked application roles.
  - The current Razorpay Edge Function calls the 4-argument overload and supplies a provider event ID.

### Decision

The legacy 3-argument overload is currently not executable by the three application roles checked. This is not evidence that it should be dropped: dependency inspection did not cover every possible dynamic SQL, external client, or operational caller. Keep it unchanged for now. Before any cleanup, search all deployed Edge Functions, scheduled jobs, database routines, and operational scripts for 3-argument calls, then remove only with explicit migration and rollback review.

The 4-argument overload remains the active service-role path and is covered by the duplicate-refund identity hardening migration. No production privileges, functions, or data were changed during this review.
