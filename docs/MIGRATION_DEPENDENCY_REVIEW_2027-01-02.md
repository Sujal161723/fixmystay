# FixMyStay Migration Dependency Review — 2 January 2027

## Outcome
The migration preflight has identified not only duplicate numeric versions but also concrete dependency-order violations. Do not run the current pending migration directory as-is against a fresh or staging database.

No migration files were renamed or edited in this review. No SQL was executed against production beyond read-only schema/history queries.

## Confirmed ordering dependencies

### A. Partner tax reminder migration is ordered before its prerequisites
File: `20270101130000_add_partner_tax_compliance_reminders.sql`

It:
- Alters `public.user_notification_preferences` to add `partner_compliance_updates_enabled`.
- Replaces `public.queue_notification_email()` and inserts into `public.notification_email_outbox`.
- Creates reminder history and reminder RPCs.

But those objects are introduced later by:
- `20270101170000_user_notification_preferences.sql` — creates `user_notification_preferences`.
- `20270101190000_notification_email_outbox.sql` — creates `notification_email_outbox`.

**Required order:** notification preferences → email outbox → partner tax reminder extension. The current filename order is the reverse for the reminder migration.

### B. Partner onboarding status notification migration is ordered before its prerequisite
File: `20270101140000_partner_onboarding_automation_and_status_notifications.sql`

Its `notify_partner_onboarding_status_change()` trigger function queries `public.user_notification_preferences` and writes to `public.user_notifications`. The preferences table is created by `20270101170000_user_notification_preferences.sql`, which currently sorts later.

**Required order:** create notification preferences before installing this status-notification trigger function (and ensure user_notifications already exists).

### C. Email category gating depends on the email outbox
File: `20270101200000_gate_email_queue_by_notification_category.sql`

It replaces `queue_notification_email()` and inserts into `notification_email_outbox`; it must run after `20270101190000_notification_email_outbox.sql`. The current lexical order satisfies this dependency, but any renumbering must preserve it.

### D. Trigger-function privilege hardening depends on trigger functions existing
File: `20270101210000_revoke_public_execute_from_trigger_functions.sql`

It revokes privileges from several trigger functions, including functions created in earlier room-inventory, partner onboarding and payout-recovery migrations. It must run after all named functions exist. Preserve this ordering when resolving duplicate versions.

## Duplicate version collisions
The 12 duplicate numeric prefixes documented in `docs/MIGRATION_PREFLIGHT_BLOCKERS_2027-01-02.md` remain unresolved. The two files sharing a prefix are separate migrations; Supabase cannot record both under the same migration version.

## Safe repair strategy (not yet applied)
1. Create a dependency graph for the complete pending migration set, including table, column, function, trigger, enum, extension, and policy prerequisites.
2. Choose unique timestamp versions for the colliding files and move the two notification-dependent migrations after their prerequisites. Keep dependent later migrations after the functions/tables they modify.
3. Validate the entire ordered set against a disposable staging project, not production.
4. Check that every migration is idempotent where expected and that no function signature, trigger, or RLS policy is silently replaced or duplicated.
5. Run all existing CI tests and add a migration-order regression test that asserts these prerequisites sort before dependent migrations.
6. Only after a clean staging replay and explicit approval should production migration be considered.

## Explicit caution
Do not simply rename the reminder migration to a timestamp after the outbox and leave all other files untouched without checking the full graph. Its changes replace a shared trigger function, and later migrations may replace it again. The final order must preserve the intended last definition of each function.

## CI
- #968 passed: https://github.com/Sujal161723/fixmystay/actions/runs/53274941166
- #969 passed: https://github.com/Sujal161723/fixmystay/actions/runs/53274950103
