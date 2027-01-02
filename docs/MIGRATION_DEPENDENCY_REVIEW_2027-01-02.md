# FixMyStay Migration Dependency Review — 2 January 2027

## Outcome
The 12 duplicate migration version prefixes have been reconciled in GitHub, and two migration files were moved after prerequisites identified in the dependency review. Migration contents were preserved; only filenames/order changed.

**This is a repository-only repair. No production or staging SQL was executed.**

## Changes made

### Unique migration versions
The following duplicate-prefix files were moved to unique version prefixes:

| Previous file prefix | New file prefix | Migration |
|---|---|---|
| 20270101110000 | 20270101110001 | admin_staff_assign_by_email |
| 20270101113000 | 20270101113001 | support_ticket_messages |
| 20270101120000 | 20270101120001 | admin_generate_hotel_payouts |
| 20270101170000 | 20270101170001 | user_notification_preferences |
| 20270101180000 | 20270101180001 | notification_campaign_delivery_tracking |
| 20270101190000 | 20270101190001 | secure_customer_razorpay_order_verification |
| 20270101200000 | 20270101200001 | revoke_legacy_razorpay_attach |
| 20270101210000 | 20270101210001 | revoke_public_execute_from_trigger_functions |
| 20270102130000 | 20270102130001 | fix_commission_invoice_tax_rounding |
| 20270102150000 | 20270102150001 | guard_stale_failed_refund_webhooks |

Two additional files were moved to satisfy prerequisites:
- `partner_onboarding_automation_and_status_notifications` → `20270101170002`, after notification preferences at `20270101170001`.
- `add_partner_tax_compliance_reminders` → `20270101200002`, after notification preferences, email outbox, and category-gating migrations.

The original timestamps retained by their companion files are unchanged. All 167 migration files now have unique numeric version prefixes.

## Dependency order now encoded
1. `20270101170000_room_level_availability_and_maintenance_blocks.sql`
2. `20270101170001_user_notification_preferences.sql`
3. `20270101170002_partner_onboarding_automation_and_status_notifications.sql`
4. `20270101190000_notification_email_outbox.sql`
5. `20270101200000_gate_email_queue_by_notification_category.sql`
6. `20270101200001_revoke_legacy_razorpay_attach.sql`
7. `20270101200002_add_partner_tax_compliance_reminders.sql`
8. `20270101210001_revoke_public_execute_from_trigger_functions.sql`

The tax reminder migration is deliberately last among the email queue definitions because it restores the dedicated `partner_tax_compliance` preference branch after the generic email category gate replaces the same trigger function.

## Regression protection
Added `tests/migration-order-contract.test.mjs` and wired it into CI. It checks:
- no duplicate migration version prefixes;
- preferences before partner onboarding status triggers;
- email outbox and category gate before tax reminders;
- trigger-function revocations after trigger functions exist;
- partner tax compliance email preference remains explicit in the final reminder migration.

A read-only production inspection also confirmed the currently installed `queue_notification_email()` definition contains the dedicated partner-compliance preference branch and that the preference column exists.

## CI
- CI #968 passed: https://github.com/Sujal161723/fixmystay/actions/runs/53274941166
- CI #969 passed: https://github.com/Sujal161723/fixmystay/actions/runs/53274950103
- CI #975 was triggered by the migration ordering repair and test addition: https://github.com/Sujal161723/fixmystay/actions/runs/53275603262

## Still required
- Complete CI #975.
- Replay the complete migration set against a disposable/staging Supabase project whose starting schema matches the intended baseline.
- Validate migration history and schema parity after replay.
- Run booking, refund, payout, notification, KYC and finance regression tests in staging.
- Obtain explicit approval before any production migration.

## Safety
No migration was applied to production. No Edge Function was deployed. No payment, refund, payout, or customer data was modified.


## Production migration-history reconciliation — read-only check

A fresh read-only comparison on 2 January 2027 found:

- Repository currently contains **167** SQL migration files.
- Production `supabase_migrations.schema_migrations` contains **170** applied rows.
- Latest production migration-history version is `20270102080327`.
- The version prefixes in the current repository do **not** correspond one-to-one with the versions recorded in production. The applied ledger also retains historical migration names that differ from current filenames.

This means a simple prefix comparison or filename-to-ledger-name comparison produces false "pending" and "missing" classifications. It is not safe to bulk-rename, mark migrations applied, or replay old files based only on those comparisons. The 3-row count difference is not, by itself, proof of schema drift.

### Required next reconciliation

Before any migration replay or production push:
1. Build an explicit mapping from each current migration file to its historical applied ledger row, using Git history/commit changes and SQL content—not filename similarity alone.
2. Identify the genuinely unapplied migrations from that mapping.
3. Compare the resulting expected schema objects against the live catalog.
4. Replay only the confirmed unapplied migrations in a disposable staging project with a known baseline.

No production DDL, migration repair, or Edge Function deployment was performed during this check.


## File-to-ledger reconciliation — second pass

Compared the current migration basenames with the 170 production ledger names.

- **134** current migration files have an exact basename match in production history.
- **16** additional current files have clear legacy-name/prefix differences and need explicit alias mapping (for example, current `support_ticket_messages` vs applied ledger name `support_ticket_messages_and_notes`; several 2026-12-31 files also retain a date token in the ledger name).
- **17** current files dated after the latest applied production version `20270102080327` are candidate unapplied migrations. This is a candidate classification, not permission to push them.
- **20** production ledger names have no same-name SQL file in the current migration directory:

```text
add_customer_and_partner_onboarding
realtime_publish_hotel_photos
create_private_hotel_kyc_storage_bucket
add_safe_failed_refund_retry_history
add_admin_refund_attempt_history_view
calculate_payout_commission_after_full_refunds
add_processed_refund_payout_reconciliation_queue
add_refund_carry_forward_to_future_hotel_payout
add_partial_refund_ledger_and_payout_sync
restrict_partial_refund_recovery_and_expose_ledger
fix_refund_ledger_admin_list_join
expose_refund_operation_status_in_finance_lists
disable_legacy_refund_webhook_rpc
settle_and_reassign_refund_recovery_adjustments
add_razorpayx_beneficiary_references
invalidate_razorpayx_beneficiary_on_bank_change
partner_read_razorpayx_beneficiary_status
enforce_beneficiary_readiness_on_payout_status
secure_payout_beneficiary_gate_trigger
fix_partner_amenities_array_aliases
```

These 20 names are **unresolved historical source gaps**, not proof of missing live schema objects: some may have been renamed, folded into later migrations, or removed after application. Exact-path GitHub history lookups for the queried historical basenames did not locate those source files. They must be recovered from Git history/backup or mapped to equivalent current SQL before we can safely reconstruct a clean replay.

### Decision

Do not run `supabase db push`, do not mark versions as applied, and do not create no-op placeholder migrations to silence the mismatch. First recover/verify the 20 historical definitions and build a signed-off file → ledger → schema-object mapping. The current main-branch CI run for commit `3d690b8823d8e307fc72f0a0ab254947b6ce1712` completed its validation job successfully.


## Confirmed historical alias mappings

The following current files were matched to production ledger entries using the applied ledger names and the corresponding migration-introduction/rename commits. These are aliases for already-applied migrations, not pending work:

| Current repository file | Production ledger name |
|---|---|
| `202612310014_secure_single_super_admin.sql` | `secure_single_super_admin_bootstrap` |
| `202612310018_super_admin_partner_profile_access.sql` | `super_admin_view_partner_profiles` |
| `202612310020_validate_hotel_status_booking_hold.sql` | `validate_hotel_status_when_holding_booking` |
| `202612310023_allow_razorpay_order_retry_after_failure.sql` | `allow_razorpay_order_retry_after_failed_payment` |
| `202612310026_enable_customer_partner_admin_realtime.sql` | `202612310026_enable_customer_partner_admin_realtime` |
| `202612310027_super_admin_booking_payment_visibility.sql` | `202612310027_super_admin_booking_payment_visibility` |
| `202612310028_customer_cancellation_request_workflow.sql` | `202612310028_customer_cancellation_request_workflow` |
| `202612310029_harden_cancellation_request_policy.sql` | `202612310029_harden_cancellation_request_policy` |
| `202612310030_partner_cancellation_review_permissions.sql` | `202612310030_partner_cancellation_review_permissions` |
| `202612310037_revoke_anon_admin_rpcs.sql` | `202612310037_revoke_anon_admin_rpcs` |
| `202612310038_move_btree_gist_to_extensions.sql` | `202612310038_move_btree_gist_to_extensions` |
| `202612310039_harden_admin_rpc_search_paths.sql` | `202612310039_harden_admin_rpc_search_paths` |
| `20270101113001_support_ticket_messages.sql` | `support_ticket_messages_and_notes` |
| `20270101120001_admin_generate_hotel_payouts.sql` | `admin_generate_hotel_payout_drafts` |
| `20270101195000_atomic_razorpay_order_creation.sql` | `20270101195000_atomic_razorpay_order_creation` |
| `20270101200001_revoke_legacy_razorpay_attach.sql` | `20270101200000_revoke_legacy_razorpay_attach` |

The mapping is based on version history and the matching migration changes, not just similar words. The remaining 20 ledger names still need source recovery or a reviewed replacement-equivalence proof. Do not count these aliases as 16 missing database changes.


## Read-only live catalog evidence for unresolved historical names

A read-only PostgreSQL catalog pass was performed after the ledger/name comparison. It confirms that several historical migration effects have surviving database objects, but **does not establish which migration created them or whether the original SQL is equivalent to the current repository file**.

Observed objects relevant to the unresolved entries:

- Refund history and ledger: `refund_operation_attempt_history`, `razorpay_refund_ledger`, `admin_list_refund_attempt_history()`, `admin_list_razorpay_refund_ledger()`.
- Refund payout reconciliation/recovery: `hotel_refund_payout_reconciliation`, `hotel_refund_recovery_adjustments`, `admin_list_refund_payout_reconciliation()`, `admin_attach_refund_to_next_payout(uuid,uuid)`, `admin_sync_processed_refund_payouts()`.
- Beneficiary lifecycle: `hotel_payout_bank_profiles`, `hotel_payout_bank_profile_history`, `invalidate_razorpayx_beneficiary_on_bank_change()`, `partner_get_razorpayx_beneficiary_status()`, `enforce_hotel_payout_beneficiary_readiness()`; corresponding bank-profile and payout triggers are present.
- KYC storage metadata: `hotel_kyc_documents` exists. The current repository also contains private KYC storage path policy repair migrations.
- Customer/partner account foundation: `profiles` and `user_roles` exist.
- Partner amenities: `partner_update_room_category_amenities(uuid,uuid,text[])` exists.
- Realtime publication: `hotel_photos` and `hotel_payouts` are members of `supabase_realtime`. This catalog query did not show the other queried support/refund tables in the publication.

This narrows the recovery work but does not close it. In particular, historical migration names such as `add_safe_failed_refund_retry_history`, `add_refund_carry_forward_to_future_hotel_payout`, and the refund reconciliation fixes require source-level comparison of table constraints, function bodies, grants, and triggers. A similarly named current object is not sufficient proof.

### Remaining decision

Do not fabricate replacement migration files or mark old versions as applied based only on object presence. The next safe pass is to compare the exact live definitions (`pg_get_functiondef`, table columns/constraints/indexes, trigger definitions, RLS policies, storage bucket/policies and publication membership) against the latest repository SQL and the historical commit patches. Any discrepancy must be classified as:
1. already represented by a current migration;
2. superseded by a later migration;
3. live-only/manual change with no recoverable source; or
4. genuinely absent/unsafe.

No DDL, migration, function deployment, or data mutation was performed in this catalog pass.


## Exact live-definition comparison — critical discrepancies

The next read-only pass retrieved live function bodies with `pg_get_functiondef` and compared distinctive logic against current repository migrations. This found material differences; these are not merely historical filename aliases.

| Area | Live production definition | Current repository correction | Assessment |
|---|---|---|---|
| Payout calculation | `admin_generate_hotel_payouts(date,date)` subtracts only payment attempts whose status is `refunded`, and calculates payout line items from payment attempts rather than the refund ledger. | `20270104120000_calculate_payouts_from_actual_refund_ledger.sql` uses confirmed refund-ledger sums, handles partial refunds, and aggregates booking-level payout items. | **Critical unapplied correction.** Partial refunds can be omitted from production payout calculations. |
| Refund failed webhook | Live `webhook_mark_razorpay_refund_failed(text,text,text,text)` selects a refund operation without latest-attempt ordering and does not check archived attempt history or stale provider refund IDs before marking it failed. | `20270102150001_guard_stale_failed_refund_webhooks.sql` and `20270102160000_ignore_late_webhooks_from_retried_refunds.sql` add latest-attempt locking and stale-event protection. | **Critical unapplied correction.** A late event can affect the active refund operation. |
| Refund processed webhook | Live four-argument overload does not check archived attempt history; duplicate provider refund ID validation compares amount only. A separate legacy three-argument overload also remains in the catalog. | `20270102160000_ignore_late_webhooks_from_retried_refunds.sql` adds historical-attempt checks; `20270104160000_bind_duplicate_refund_ids_to_original_payment.sql` binds duplicate IDs to the same refund operation and payment attempt. | **Critical unapplied corrections.** Duplicate/stale refund events are not fully bound to the intended attempt. The legacy three-argument overload requires explicit ACL and caller review. |
| Refund recovery reassignment | Live `admin_reassign_failed_refund_recovery(uuid,uuid)` restores the adjustment to the old failed payout before subtracting it from the new payout. | `20270104150000_reassign_refund_recovery_without_mutating_failed_payout.sql` leaves the failed payout unchanged and updates only the new draft. | **Critical unapplied correction.** Current production function mutates a failed historical payout. |
| Refund recovery reversal | Live `sync_refund_recovery_on_payout_settlement()` only changes attached adjustments to collected when a payout becomes paid. It has no paid-to-failed reversal branch. | `20270104110000_reopen_refund_recovery_after_payout_reversal.sql` reopens collected adjustments when a paid payout is reversed to failed. | **Critical unapplied correction.** A reversal can leave a recovery marked collected. |
| Partner amenities | Live `partner_update_room_category_amenities(uuid,uuid,text[])` matches the current repository implementation in the inspected body. | `20270101244000_atomic_partner_category_amenities_update.sql`. | Current implementation appears represented; historical alias still needs ledger/source mapping. |
| Beneficiary gate | Live readiness trigger function and bank-change invalidation function exist, with matching trigger objects. | Current repository contains the beneficiary gate and bank-change invalidation migrations. | Object presence confirmed; full ACL/policy/column comparison remains open. |

### Realtime publication comparison

The live `supabase_realtime` publication currently includes 13 public tables. Of the operational tables specifically queried, the following are present: `booking_cancellation_requests`, `booking_events`, `bookings`, `hotel_payouts`, `hotel_photos`, `hotels`, `partner_commission_credit_notes`, `partner_commission_invoices`, `rate_plans`, `room_categories`, `rooms`, `support_ticket_messages`, and `support_tickets`.

The queried `refund_operations`, `hotel_refund_payout_reconciliation`, and several finance ledger tables were not present in the publication. This may be intentional; compare with frontend subscriptions before treating it as a defect.

### Release implication

Do not deploy the finance migrations as an unreviewed batch. Before any application:
1. Verify exact function signatures and all callers for both refund-processed overloads.
2. Review grants for the legacy three-argument overload and confirm no deployed Edge Function still calls it.
3. Replay the ordered pending migration set against a disposable staging project with the production schema baseline.
4. Run refund retry, stale webhook, partial refund payout calculation, payout reversal and recovery reassignment tests.
5. Require explicit approval before production DDL or Edge Function deployment.

No production schema or data was changed during this comparison.


## Refund webhook overload and caller/permission review

Read-only ACL inspection of both live overloads of `public.webhook_mark_razorpay_refund_processed` found:

| Signature | anon EXECUTE | authenticated EXECUTE | service_role EXECUTE |
|---|---:|---:|---:|
| `(text,text,bigint)` legacy 3-argument overload | No | No | No |
| `(text,text,bigint,text)` event-ID 4-argument overload | No | No | Yes |

The legacy overload's ACL is restricted to the database owner (postgres) in the inspected catalog. It is not callable by the public API roles or service_role, so it is not currently an exposed RPC path. Do not drop it as part of this audit without checking database-owner jobs, migration tooling and any operator scripts.

The current repository's `supabase/functions/razorpay-payments/index.ts` contains two 4-argument RPC call sites: signed `refund.processed` webhook handling and authenticated admin refund reconciliation (the latter invokes through the service-role client after provider ID/payment/amount checks). No 3-argument call appears in that inspected Edge Function. This confirms the active application code path uses the four-argument overload; it does not prove there are no external/manual callers outside the repository.

### Decision

- Keep the 3-argument overload disabled; do not grant it to service_role.
- The four-argument overload is the only live RPC overload currently granted to service_role.
- Its live body still lacks the repository's later historical-attempt and duplicate-ID identity checks, so the newer migration remains a required correction before release.
- Review any database-owner scripts and historical retry jobs before considering removal of the legacy overload.

No ACLs or function definitions were changed.


## 2 January 2027 — Follow-up static review: processed refund retry regression

A cross-migration review found that the later migration
`20270104160000_bind_duplicate_refund_ids_to_original_payment.sql`
replaced the four-argument `webhook_mark_razorpay_refund_processed` function
but did not carry forward two stale-retry protections added by
`20270102160000_ignore_late_webhooks_from_retried_refunds.sql`:

- It did not check `refund_operation_attempt_history` for a provider refund ID
  belonging to an archived retry attempt.
- It did not reject a provider refund ID that differs from the active operation's
  already-set provider refund ID.
- It selected the refund operation without ordering by `created_at`, unlike the
  preceding migration's latest-operation selection.

This could allow a late processed event from an older retry to be considered
against the active refund operation after the later function replacement. The
later migration has now been amended to restore both historical/active provider
ID guards and select the latest refund operation before validating the duplicate
refund identity.

A regression contract assertion was added to
`tests/cancellation-refund-workflow-contract.test.mjs`.

Commits:
- Migration correction: `e2de926f0c15930edbbe74b7067b8c81c209d678`
- Regression test: `c938dc1ee2d6c29cb0e8f17b8eeb33b8fcf03e89`

CI run for the latest commit: https://github.com/Sujal161723/fixmystay/actions/runs/53278616929

This was a repository-only correction. The production database migration and
Edge Function were not changed or deployed. Staging replay remains blocked
until a separate staging project is provisioned and migration history is
reconciled.


## 2 January 2027 — Follow-up payout calculation and capture-state review

Reviewed the revised payout calculation against the repository's payment webhook flow and read-only production catalog.

Findings:

- The payout generator includes payment attempts in `captured` or `refunded` state and calculates refund deductions from the refund ledger, capped at the captured amount per payment attempt.
- Refunds are aggregated per payment attempt and then booking-level totals are aggregated before inserting payout items. This matches the unique payout-item key `(payout_id, booking_id)` and avoids one line per payment attempt.
- The current payment-confirmation function locks the booking before changing its status. The first valid capture can confirm an active hold; a later capture against a no-longer-held booking is marked `refund_required`. The payout generator excludes `refund_required`, so late captures for expired holds are not treated as hotel revenue.
- Production `payment_attempts` indexes include a partial unique index for one `created` attempt per booking, but do not globally enforce one captured attempt per booking. The booking-lock/status transition is therefore an important part of the safety model; this needs an integration test with two distinct captured provider payments racing against the same booking.
- The live production `bookings` and `payment_attempts` tables currently have no real booking/payment fixtures, so this race and the payout calculation cannot be proven with production data.

Additional staging test requirement:
- Create one disposable booking hold and two distinct staging payment attempts/provider captures for it.
- Race the signed capture callbacks.
- Assert exactly one payment attempt becomes `captured` and confirms the booking; the other must become `refund_required`.
- Assert payout generation includes only the confirmed capture and excludes the late capture.
- Separately test a captured payment with multiple partial refund ledger rows; total refund must be capped at captured amount and the payout item must remain a single booking-level row.

No production writes, DDL, migration applications, payment actions or Edge Function deployments were performed in this review.
