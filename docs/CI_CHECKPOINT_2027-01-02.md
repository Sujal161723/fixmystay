# CI verification checkpoint — 2 January 2027

## Latest verified run

GitHub Actions run #917 completed successfully on commit `e987d712b8af83f34844ff1256d0b4584ff8c501`.

Run: https://github.com/Sujal161723/fixmystay/actions/runs/53271985682

Verified successful steps:
- ESLint
- Razorpay Edge Function type checks
- RazorpayX payout transfer, webhook and beneficiary type checks
- Notification email dispatcher type checks
- Partner commission invoice and credit-note Edge Function type checks
- Razorpay security tests
- RazorpayX payout webhook security tests
- RazorpayX payout transfer security tests
- Payout and email dispatch concurrency contract tests
- TypeScript validation
- Production build
- Production server startup
- Public Customer, Partner and Admin portal smoke tests
- Booking and Razorpay concurrency integration-test syntax validation

This is a green code/CI checkpoint. It does not prove live provider transactions or a production deployment.

## Outstanding launch gates

- Supabase Auth leaked-password protection is still disabled and must be enabled by an authorized project administrator in Auth security settings.
- The connected Supabase database has no hotel, room, booking, payment-attempt or payout records. A controlled staging fixture is required before genuine booking/payment/refund/payout E2E testing.
- Razorpay Test Mode and RazorpayX provider calls, refund reconciliation and email delivery still require controlled credentials and test accounts.
- GST invoice settings must remain disabled until the legal supplier name, GSTIN and tax configuration are supplied and approved.
- The connected Vercel account previously returned a project-creation permission error and currently has no verified FixMyStay project/deployment. Do not claim production hosting or domain verification.
- Public paid bookings must remain disabled until the staging, provider, hosting, tax, email and business/finance sign-offs are evidenced.

## Security review notes

- The anonymous SECURITY DEFINER room availability RPC is an intentional public, read-only customer search endpoint. It is bounded and filters to approved, available inventory; do not revoke it without replacing the public search path.
- Authenticated-callable SECURITY DEFINER RPC warnings require function-by-function authorization review. Do not bulk-revoke grants; the reviewed functions use direct user identity or delegated partner ownership/staff checks.
- Keep the Auth leaked-password protection warning visible until the dashboard setting is actually enabled and rechecked.


## 2 January 2027 — Payment capture race harness and latest CI

Latest CI run: https://github.com/Sujal161723/fixmystay/actions/runs/53279561417

Commit: `44da47ebde33dd509f08522601d70cde8e57b06f`

The run completed successfully for:
- ESLint and all configured Deno Edge Function type checks
- Razorpay and RazorpayX security tests
- Payout/email and migration-order contract tests
- Staging-target safety guard tests
- TypeScript validation and production build
- Customer, Partner and Admin portal smoke tests

Important qualification: the booking-concurrency, Razorpay checkout-concurrency, and new payment-capture race integration suites were all **skipped**, not executed, because no staging project and disposable test fixtures/secrets were configured in CI. A green workflow therefore confirms code checks and smoke tests only; it is not evidence of real staging concurrency or provider transactions.

### New payment capture race harness

Added `tests/payment-capture-race.integration.mjs` and registered it as `npm run test:payment-capture-race`. It requires two distinct unlinked payment attempts for one disposable staging booking, one `created` and one `failed` (the schema permits only one created attempt per booking), with the same INR amount. It sends two concurrently signed synthetic `payment.captured` webhooks and checks:
- exactly one attempt becomes `captured`;
- the other becomes `refund_required`;
- the booking is confirmed and its payment reference matches the winning attempt.

This is a synthetic webhook concurrency test, not a real Razorpay settlement test. The fixture is destructive to its test booking and must not be reused.

Runbook: https://github.com/Sujal161723/fixmystay/blob/main/docs/STAGING_INTEGRATION_TEST_RUNBOOK.md

### Hosting discovery

A fresh Vercel Git deployment-context lookup for `Sujal161723/fixmystay` returned the user's Hobby team but no linked Git projects. The repository also has no `.vercel/project.json` or `vercel.json`. Hosting, domain attachment, and production deployment remain unverified; do not create a duplicate project or claim a deployment.

### Remaining hard blockers

- Provision and identify a separate staging Supabase project; no staging project is currently visible in the connected account.
- Configure protected staging-only CI secrets and disposable hotel/room/rate-plan/customer/payment fixtures.
- Execute, rather than skip, all three staging integration suites.
- Confirm Vercel project ownership/linkage, environment variables, domain DNS and production deployment.
- Complete refund, payout, invoice, email, Auth security and business/finance sign-offs.

No production database, migration, Edge Function deployment, payment, refund or payout was changed during this checkpoint.
