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
