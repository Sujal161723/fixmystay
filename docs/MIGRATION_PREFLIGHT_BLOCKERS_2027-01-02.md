# FixMyStay Migration Preflight — 2 January 2027

## Result
**Migration deployment is blocked pending migration-history reconciliation.** This is a read-only preflight; no migration was applied, repaired, renamed, or deployed.

## Live project
- Supabase project: `fixmystay`
- Project ref: `qwdyrerqxcpekxweeopk`
- Latest recorded migration: `20270102080327` — `atomic_notification_email_claims`
- Latest project status at audit time: `ACTIVE_HEALTHY`

## Repository inventory
- SQL migration files in `supabase/migrations`: 167
- Files with filename versions later than the latest live migration: 66
- Duplicate migration version prefixes: 12
- None of the 12 duplicate version prefixes were present in the live migration history at the time of the read-only check.

### Duplicate version prefixes

| Version | Conflicting migration files |
|---|---|
| 20270101110000 | `add_monthly_gst_reconciliation_reporting`; `admin_staff_assign_by_email` |
| 20270101113000 | `add_partner_wise_gst_reconciliation`; `support_ticket_messages` |
| 20270101120000 | `add_partner_tax_compliance_overview`; `admin_generate_hotel_payouts` |
| 20270101130000 | `add_partner_tax_compliance_reminders`; `partner_property_review_feedback` |
| 20270101140000 | `enforce_customer_account_flags_in_booking_rpc`; `partner_onboarding_automation_and_status_notifications` |
| 20270101170000 | `room_level_availability_and_maintenance_blocks`; `user_notification_preferences` |
| 20270101180000 | `admin_payment_reconciliation_queue`; `notification_campaign_delivery_tracking` |
| 20270101190000 | `notification_email_outbox`; `secure_customer_razorpay_order_verification` |
| 20270101200000 | `gate_email_queue_by_notification_category`; `revoke_legacy_razorpay_attach` |
| 20270101210000 | `partner_view_booking_event_history`; `revoke_public_execute_from_trigger_functions` |
| 20270102130000 | `customer_saved_guest_profiles`; `fix_commission_invoice_tax_rounding` |
| 20270102150000 | `customer_verified_hotel_reviews`; `guard_stale_failed_refund_webhooks` |

## Why this blocks deployment
Supabase migration versions are derived from the numeric filename prefix. Two different files with the same version cannot be treated as two distinct migration-history entries. A deploy/push may reject the duplicate version or produce an ambiguous migration history.

The duplicate prefixes must be reconciled deliberately. Do not blindly rename files: migration ordering and dependencies matter, and some functions/tables may be referenced by later migrations. Before changing filenames, inspect dependency order and confirm which migrations have already been applied in every target environment.

## Safe next sequence
1. Build a dependency map for all 66 pending migrations, starting from the latest live version.
2. Reconcile the 12 duplicate version prefixes using unique versions that preserve dependency order.
3. Validate the complete migration set against a disposable/staging Supabase project with a schema matching production.
4. Run the finance and booking regression suites, including partial refunds, duplicate webhook IDs, payout reversal/recovery, and overlapping payout periods.
5. Compare the staging schema and migration history with the intended repository state.
6. Only after staging passes, request explicit approval before any production migration.

## Related CI
- CI #968 passed: https://github.com/Sujal161723/fixmystay/actions/runs/53274941166
- CI #969 passed: https://github.com/Sujal161723/fixmystay/actions/runs/53274950103

## Safety
No DDL, migration, Edge Function deployment, payment, payout, or production data changes were performed. No staging branch was found on the connected Supabase project; the project's branch list returned empty.
