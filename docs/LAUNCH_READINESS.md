# FixMyStay launch readiness

This checklist separates repository/CI verification from live provider and business verification. A green build is not a live-booking sign-off.

## Verified in the connected project

- Supabase project is healthy and active in the Mumbai region.
- Database migrations through `20270102000000_restrict_room_search_rpc_to_authenticated_users` are recorded as applied.
- The room availability RPC requires an authenticated user; anonymous EXECUTE permission is revoked and verified.
- Razorpay checkout, order-claim recovery, RazorpayX payout/reconciliation, commission invoice, credit-note and email-dispatch Edge Functions are deployed and ACTIVE.
- GitHub Actions run #621 passed lint, Deno type checks, payment/payout security tests, TypeScript, production build and public portal smoke tests.
- The checkout concurrency integration harness is committed and its syntax is checked in CI. It has not yet been run against a dedicated staging booking and Razorpay Test Mode.

## Blocking real-world launch verification

### 1. Supply real operational inventory
- Create and verify the first hotel/partner record.
- Complete owner identity/KYC, property address, bank and tax profile review.
- Add room categories, rooms, rate plans, prices, guest limits, photos and operating/maintenance blocks.
- Complete the hotel's go-live checklist and approve it.
- Confirm the public listing and availability search show only approved, ready inventory.

Current connected database snapshot: 0 hotels, 0 rooms, 0 bookings, 0 payment attempts; 3 profiles and 1 user-role record. There is no real inventory against which to run a booking journey.

### 2. Complete customer-to-partner booking journey
- Use separate customer and partner accounts.
- Search, select a rate plan, create an inventory hold and verify overlapping concurrent requests cannot double-book the room.
- Confirm customer booking history, partner booking queue and admin booking view agree.
- Verify check-in, housekeeping, checkout, cancellation request and audit history.

### 3. Verify payments and refunds in Razorpay Test Mode
- Configure test keys and webhook secret in Supabase Edge Function secrets.
- Run `npm run test:razorpay-concurrency` against a disposable staging booking.
- Test success, failure, duplicate and out-of-order webhooks, late capture after hold expiry, refund success/failure and manual reconciliation.
- Confirm provider order/payment/refund identifiers and database ledger agree.
- Never run this test against production keys or a real customer booking.

### 4. Verify finance, tax and communications
- Configure legal entity, GSTIN, state/place-of-supply, commission rules, invoice numbering and invoice branding.
- Generate a real sample commission invoice and refund credit note; verify PDF contents and private access.
- Configure verified email sender/domain and provider credentials.
- Deliver booking, cancellation, partner onboarding, invoice and payout emails to controlled test inboxes.
- Verify retry, failure and audit history. A queued email is not proof of delivery.

### 5. Verify partner payouts
- Configure RazorpayX test credentials and approved partner beneficiary/fund account.
- Run a test payout and reconcile accepted, processed, failed, reversed and unmatched webhook states.
- Verify UTR/receipt, payout statement, refund offsets and commission calculations.
- Keep live payouts disabled until finance signs off the test reconciliation.

### 6. Production hosting and security sign-off
- Connect the GitHub repository to the intended Vercel project.
- Set production environment variables and server-side secrets in the correct environments.
- Verify the production deployment, domain, HTTPS, auth redirect allow-list and customer/partner/admin route access.
- Enable leaked-password protection in Supabase Auth.
- Review the remaining SECURITY DEFINER lint warnings function-by-function; do not bulk-revoke admin RPC grants without checking each function's internal authorization guard.
- Configure backups/PITR, monitoring/alerts, log retention, rate limits, incident contacts and support workflows.
- Publish and review privacy, terms, cancellation, refund, GST invoice and partner settlement policies.

## Release decision

Do not accept public paid bookings until sections 1–6 have evidence attached and an owner has signed off. The repository can be code-complete while the service is not operationally launch-ready; these are separate milestones.


## Current verification snapshot — 1 January 2027

This section supersedes older CI/run references above where they conflict.

### Completed in the latest inventory security pass
- Admin room/category/rate-plan create and update paths use the atomic `admin_mutate_inventory` RPC, which authorizes Super Admin and writes its audit event in the same transaction.
- Partner category, room and rate-plan creation use the owner-scoped `partner_create_inventory_item` RPC with atomic audit logging.
- Partner category amenity changes use `partner_update_room_category_amenities`, with owner/property checks and atomic audit logging.
- Direct INSERT, UPDATE, DELETE and TRUNCATE privileges on `room_categories`, `rooms` and `rate_plans` have been revoked from `anon` and `authenticated`; partner-owner ALL policies were removed. Reads remain governed by existing SELECT policies. Supported mutations must go through guarded RPCs.
- Live database privilege verification returned no remaining anon/authenticated DML or TRUNCATE grants on those three inventory tables.
- Partner room inventory block create/release now writes audit events atomically.

### Verified blockers — do not mark launch-ready
- Latest GitHub Actions run #693 is still in progress; no green result has been confirmed for the newest commit.
- Connected Supabase project is ACTIVE_HEALTHY in Mumbai.
- Live database currently has 0 hotels, 0 rooms, 0 bookings, 0 payment attempts and 0 hotel payouts. A real customer/partner booking and settlement journey cannot be executed without staging fixtures.
- The connected Vercel team currently reports no linked projects and no deployments. Production hosting/domain configuration is therefore not verified in this connected Vercel account.
- The deployed Supabase Edge Function list currently does not include `razorpayx-payout-transfer`, although source exists in the repository. It must be deployed after its required RazorpayX configuration is safely supplied and verified.
- Razorpay Test Mode, refund webhooks, Resend email delivery and RazorpayX payout provider calls remain unverified against real provider test credentials.
- A queued email, active Edge Function or successful SQL migration is not proof of provider delivery or a completed payout.

### Required release evidence
1. CI run #693 and the follow-up run for this snapshot must complete successfully.
2. Create an isolated staging hotel, partner owner, customer, KYC/tax/bank profile, room inventory and rate plan.
3. Run customer booking hold, concurrent booking, checkout, cancellation and refund flows against disposable staging records.
4. Deploy and test the RazorpayX payout transfer Edge Function in provider test mode; reconcile every terminal and non-terminal payout state.
5. Verify GST invoice/credit-note PDF contents and private access, and deliver emails to controlled inboxes.
6. Link the intended Vercel project to this repository, configure environment variables and domain/auth redirects, and verify production deployment and operational controls.
7. Obtain finance, support and business sign-off before enabling public paid bookings.


### Additional checks completed after the previous snapshot

- Confirmed live Supabase Edge Functions include `razorpay-payments`, `razorpayx-beneficiary`, `razorpayx-payout-webhook`, `razorpayx-payout-reconcile`, `partner-commission-invoice`, `partner-commission-credit-note` and `notification-email-dispatch`.
- Confirmed `razorpayx-payout-transfer` is still absent from the deployed function list. An attempt to deploy it was blocked by the deployment tool; no deployment is claimed.
- Confirmed private `partner-invoices` storage bucket exists.
- Confirmed platform GST invoice settings are disabled and supplier legal name/GSTIN are unset. Invoices must stay disabled until the legal supplier details, GSTIN, state/place-of-supply details and SAC/tax configuration are provided and approved.
- Confirmed pg_cron is enabled and the booking-hold expiry job runs every minute. No email-dispatch cron job is configured; the email dispatcher requires its secret and an approved schedule/internal trigger.
- Confirmed the connected Vercel team denied project creation permission (403). No Vercel project or production deployment was created. Domain-project lookup is also denied for the connected Vercel account.
- Added `tests/booking-hold-concurrency.integration.mjs` and the `test:booking-concurrency` script. It is staging-only, leaves one winning hold to expire naturally, and is not a green result until run with the documented disposable test credentials.
- Added contract tests for booking holds, Razorpay payment/refund reconciliation, partner inventory write restrictions and audited amenities updates. Latest GitHub Actions run #706 is queued; green status is not yet verified.


## Verified release checkpoint — 1 January 2027, 16:35 IST

This checkpoint supersedes the older CI and migration statements above.

### Code and database verification
- GitHub Actions run #709 completed successfully: ESLint, Razorpay and RazorpayX security tests, partner invoice Edge Function type checks, TypeScript validation, production build, public Customer/Partner/Admin portal smoke tests and booking/Razorpay concurrency test syntax validation all passed.
- Run: https://github.com/Sujal161723/fixmystay/actions/runs/53129112737
- Connected Supabase migration history includes `harden_booking_room_reassignment` (version `20270101110126`).
- The live room-reassignment RPC hardening rejects expired booking holds and locks source/target rooms in deterministic UUID order.
- Latest live data check: 0 hotels, 0 rooms, 0 bookings, 0 payment attempts and 0 hotel payouts. There is still no disposable staging inventory/account fixture for end-to-end booking and payment verification.

### Still blocking production launch
- Vercel project creation remains blocked by connected-account permission (403); no production deployment/domain verification is claimed.
- Razorpay Test Mode, RazorpayX test payout transfer, refund reconciliation and email delivery still need provider credentials and controlled test accounts.
- The `razorpayx-payout-transfer` Edge Function is not confirmed deployed.
- Platform GST invoice settings remain disabled until legal supplier name, GSTIN and tax configuration are supplied and approved.
- Staging booking concurrency test has only passed syntax validation; it has not been executed against disposable staging data.
- No real booking, payment, refund, payout, or email delivery has been proven end-to-end.

### Release gate
A green CI build is necessary but is not production launch approval. Keep public paid bookings disabled until Vercel hosting, real staging inventory, payment/refund/payout tests, invoice/email checks and business/finance sign-off are complete.


### Supabase advisor checkpoint — 1 January 2027
- Latest critical-severity security advisor query returned no findings.
- Warning-level security checks report one anonymous-executable SECURITY DEFINER function: `public_search_available_rooms`. Its current implementation returns only approved public listing/room/rate availability fields and validates destination, future check-in and duration; this is the intended unauthenticated customer search path. Keep it under review as a deliberately public RPC.
- Supabase Auth leaked-password protection is currently disabled and must be enabled in the Auth security settings before public launch.
- The advisor reports 90 authenticated-executable SECURITY DEFINER functions. These must be reviewed function-by-function for internal role/ownership checks; do not bulk-revoke grants because many are intended RPC entry points with authorization inside the function.
- Performance advisor reports multiple permissive RLS policies on 40 table/action combinations. These are performance/maintainability warnings, not proof of data exposure; review and consolidate only where policy semantics remain unchanged.


### SECURITY DEFINER follow-up
- Live SQL audit confirmed all 90 public-schema SECURITY DEFINER functions executable by `authenticated` have an empty configured search_path (`search_path = ''`).
- A source scan of `admin_*` SECURITY DEFINER functions found authorization-marker checks in every result; six partner read RPCs that do not call `auth.uid()` directly delegate ownership/staff authorization to `private.is_hotel_partner(hotel_id)`, which checks the authenticated owner or assigned hotel role.
- This is a targeted static/live-config audit, not a substitute for a full manual authorization review of every RPC and its caller. Preserve this review as a release task; do not bulk-revoke authenticated EXECUTE grants.


## Latest checkpoint — 1 January 2027, 16:45 IST

### Newly completed
- GitHub Actions run #712 completed successfully on commit `52315b0221cea589b3c228786f2fc2ea1473cc83`: lint, Deno checks, Razorpay/RazorpayX tests, TypeScript, production build, portal smoke tests and integration-test syntax all passed.
- Deployed `razorpayx-payout-transfer` to the connected Supabase project. Live Edge Function listing confirms status ACTIVE, version 1, `verify_jwt=false`. The function performs its own Supabase session validation and requires a Super Admin role before preparing or dispatching a payout.
- Added `supabase/functions/razorpayx-payout-transfer/security_test.ts` to assert authentication, Super Admin gating, database-derived amount/beneficiary, provider idempotency, no low-balance queueing, guarded result recording and absence of a service-role key in the function.
- Added the new payout-transfer security test to GitHub Actions. Runs #713 and #714 are in progress/pending; their results are not yet verified.

### Still not verified
- RazorpayX provider credentials and payout test mode have not been configured/verified; no payout was sent.
- Vercel project/deployment remains unavailable to the connected team (project creation previously returned 403; current project/deployment search returns zero).
- Staging inventory and accounts remain absent; no real booking/payment/refund/payout/email end-to-end journey has been completed.
- GST supplier details and Auth leaked-password protection remain outstanding.


### Additional database privilege hardening — 1 January 2027
- A full effective-privilege audit found that API roles had TRUNCATE on a number of RLS-enabled public tables. RLS does not protect against TRUNCATE, so this was treated as a security issue.
- Applied migration `20270101111011_revoke_public_truncate_and_default_privileges` to the connected Supabase project.
- Live verification now reports 0 of 50 public base tables with effective TRUNCATE permission for `anon`, and 0 of 50 for `authenticated`.
- All 50 current public base tables are owned by `postgres`; postgres-owned future public tables also have TRUNCATE removed from their default privileges.
- The platform-owned `supabase_admin` default ACL cannot be changed from the connected `postgres` role (permission denied). Current public tables are all postgres-owned and secured; if a future public table is created by `supabase_admin`, recheck its effective TRUNCATE privileges and revoke them before exposing it through the API.
- Added `tests/public-truncate-privileges.test.mjs` to the smoke-test suite to guard the migration contract.


### CI and privilege verification — latest
- GitHub Actions run #725 passed on commit `1741317d931ff74d2824af63000295d649eb82a0`: ESLint, all Razorpay/RazorpayX security tests including the new payout-transfer tests, TypeScript, production build, production-server startup, Customer/Partner/Admin smoke tests, and integration-test syntax validation.
- Run: https://github.com/Sujal161723/fixmystay/actions/runs/53130224648
- Live Supabase confirms migration ledger version `20270101111011` is applied.
- Live privilege check: 50 public base tables, 0 with RLS disabled, 0 with effective TRUNCATE for `anon`, and 0 with effective TRUNCATE for `authenticated`.
- All 50 current public base tables are owned by `postgres`; postgres default privileges now omit TRUNCATE for API roles.


### Public availability RPC hardening — 1 January 2027
- Supabase security audit flagged `public_search_available_rooms` because it is intentionally callable by anonymous customers and uses SECURITY DEFINER to read availability across booking/inventory tables.
- Reviewed the live function: it returns only approved hotels, active/ready rooms, active categories/rates, and excludes overlapping confirmed/check-in bookings, live holds and inventory blocks. It has an empty search_path and no write operations. Public execution is required for the unauthenticated customer search page, so the grant was retained rather than breaking search.
- Added a strict destination length range (2–80 characters) and a maximum of 100 returned room options to bound anonymous enumeration.
- Applied migration `20270101111610_bound_public_room_availability_search` live. Verified the deployed function retains SECURITY DEFINER with empty search_path and the intended anon/authenticated execute grants.
- Added regression assertions to `tests/public-search-contract.test.mjs`. GitHub Actions run #729 passed on commit `483e872a150aaaf58a12cd46d2c207092ea20fae`, including lint, Deno checks, payment/payout security tests, TypeScript, production build, and all portal smoke tests.
- Run: https://github.com/Sujal161723/fixmystay/actions/runs/53130790462
- Supabase security audit also reports leaked-password protection disabled. The connected Supabase tools do not expose the Auth password-security project setting, so this remains a dashboard-level action and has not been claimed as enabled.


### Supabase advisor review — 1 January 2027
- Rechecked the live security advisor after the public search hardening. The one anonymous SECURITY DEFINER warning is the intentionally public, read-only availability search described above; its input and result limits are now enforced.
- The advisor reports 15 RLS-enabled tables with no policies. Verified all 15 have no effective SELECT, INSERT or UPDATE grants for either `anon` or `authenticated`; these are intentionally closed internal finance, webhook, recovery and inventory tables, not public-data exposure.
- The advisor reports 90 authenticated-callable SECURITY DEFINER functions. Live definition audit found 83 with a direct `auth.uid()` check, 10 also delegate partner ownership/staff checks to `private.is_hotel_partner`, and no other function lacking either guard. The one separate public search RPC is intentionally public and read-only.
- Leaked-password protection remains disabled and requires the Supabase Auth dashboard setting to be enabled by an authorized project administrator.


### Live launch-state snapshot — 1 January 2027
- Supabase project status is `ACTIVE_HEALTHY` in Mumbai (`ap-south-1`).
- Verified live migration ledger version `20270101111610` for the bounded public availability search. Renamed the repository migration file and updated its regression-test reference to match the live ledger exactly.
- Verified nine deployed Edge Functions are ACTIVE, including Razorpay payments, RazorpayX beneficiary, payout webhook, payout transfer and reconciliation, partner commission invoice/credit note, and notification email dispatch.
- Live business data remains empty: 0 hotels, 0 rooms, 0 bookings, 0 payment attempts and 0 hotel payouts. This is why real booking/payment/refund/payout E2E cannot be claimed as passed.
- The booking-hold expiry cron is active and runs every minute. The notification email outbox currently has 0 pending, 0 failed and 0 sent rows; no successful delivery is evidenced by this empty queue.
- CI #730 is running for the preceding advisor documentation commit; the migration filename alignment and this snapshot will trigger a subsequent run.


### Admin portal access audit — 1 January 2027
- Audited the admin route inventory: 28 page routes exist under `app/admin`, including login, Super Admin overview/control center, hotels, bookings, finance, KYC, staff, support, notifications, reconciliation and tax operations.
- The admin login form is implemented at `/admin/login`. The dedicated hostname rewrite is configured for `admin.fixmystay.in` (`/login` → `/admin/login`), but DNS and a live Vercel deployment have not been verified; these URLs are therefore route targets, not confirmed live login endpoints.
- Found and corrected a role mismatch: the login action previously accepted both `admin` and `super_admin`, while the admin dashboard and control center require `super_admin`. Admin login now accepts only `super_admin`, consistent with the single-Super-Admin access model.
- Added `tests/admin-auth-contract.test.mjs` and included it in `npm run test:smoke` to protect the login and page-level role checks.
- The current login visual is a centered restricted-access form using the existing FIXMYSTAY brand styles. No approved reference screenshot/design URL was present in the retrieved project context, so visual parity with a separate desired design is not yet verified.
- CI #737 was triggered for the admin role hardening and contract test; await its final result before calling this change validated.


### Super Admin dashboard redesign — 1 January 2027
- Reworked `/admin/control-center` to follow the supplied hotel-management dashboard reference: dark navy persistent navigation, light FIXMYSTAY-branded workspace, global booking/guest search, notifications link, date context, KPI row, seven-day booking/revenue chart, room status panel, recent-bookings table, housekeeping status summary, today's arrivals, and operations queue.
- Retained FIXMYSTAY green as the brand accent; the sample's hotel-specific name, users, values and mock records were not copied.
- Dashboard metrics are sourced from live Supabase queries only. Booking/revenue bars, room operational states, arrivals/departures and support/KYC/payout queue figures are calculated from returned records. Empty production data therefore displays zero/empty states, not sample values.
- Added responsive layouts for smaller screens.
- Changed successful Super Admin login destination to `/admin/control-center`; legacy `/admin/dashboard` now redirects there.
- Added dashboard contract tests and included them in the smoke suite. CI #750 is queued for the latest commit; implementation is not yet CI-verified or deployed to Vercel.


### Admin workspace consistency — 1 January 2027
- Added reusable `components/admin/admin-workspace-shell.tsx` with shared dark navigation, global booking/guest search, notifications, date context and Super Admin sign-out.
- Migrated the Hotels & Properties directory and Booking Operations page to the shared workspace shell.
- Hotel directory retains live Supabase property data, city/status filtering and management links. Booking Operations retains room reassignment and cancellation/refund actions.
- Added responsive shared module styling and `tests/admin-workspace-contract.test.mjs`; included in the smoke suite.
- Dashboard and module changes are committed to GitHub. Latest CI run is pending; Vercel deployment remains blocked by project permission (403), so no live-site deployment is claimed.


### Admin finance and operations UI migration — 1 January 2027
- Migrated Finance & Payouts to the shared Admin workspace shell. Existing payout approval/status actions, draft generation, refund synchronization/recovery, RazorpayX transfer preparation/webhook retry and commission credit-note actions remain wired.
- Migrated Customer Management and Support Desk to the same shell while retaining their existing account-flag, ticket-update and ticket-message actions.
- Partner Verification already used the newer Admin console structure and was left unchanged.
- Expanded `tests/admin-workspace-contract.test.mjs` to cover shared shell navigation, booking actions, finance operations, customer flags and support actions.
- CI is pending for the latest migration/test changes. No Vercel deployment is claimed; the known project permission 403 remains an external blocker.


### Further Admin module migration — 1 January 2027
- Migrated Cancellations & Refund Operations, Reviews & Moderation, and Staff & Access Management to the shared Super Admin workspace shell.
- Preserved existing server actions for refund preparation/dispatch/reconciliation/retry, review moderation, and staff role assignment/revocation.
- Extended `tests/admin-workspace-contract.test.mjs` to assert the shared shell integration and retained action handlers for all three modules.
- CI verification for these latest changes is pending. Live Vercel deployment and real-account workflow validation remain outstanding.


### Admin workspace migration — GST, tax and platform controls (1 January 2027)
- Migrated GST reconciliation, partner tax compliance, tax invoice settings, partner tax document review, notifications, and platform settings into the shared Super Admin workspace shell.
- Preserved GST export components, partner compliance reminder queueing, tax profile/document review actions, notification send/retry actions, and platform setting/commercial terms/featured-slot actions.
- Expanded `tests/admin-workspace-contract.test.mjs` to cover all six modules and their action handlers.
- This is a consistent UI shell migration, not a claim that the underlying modules are fully live-tested. Production deployment and real-data validation remain outstanding.


### Partner workspace dashboard design — 1 January 2027
- Added a dedicated partner workspace shell using the same navy-sidebar, light-content and green-accent design language as Super Admin, with property-specific navigation and a property identity/status panel.
- Migrated the main partner dashboard into the shared shell. It receives the signed-in user's resolved property name and approval status and retains existing property-scoped Supabase queries and operational server actions.
- Partner navigation is focused on property profile/KYC/tax, bookings/calendar/cancellations, reports/payouts/bank details, invoices and notifications. No Super Admin navigation is exposed in the partner shell.
- Added partner workspace contract tests to the smoke-test suite. CI and deployment verification are pending.
