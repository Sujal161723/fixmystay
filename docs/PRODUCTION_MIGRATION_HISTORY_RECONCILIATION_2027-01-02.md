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
