# FIXMYSTAY

FIXMYSTAY is a multi-tenant hotel booking and property operations platform built with Next.js and Supabase.

## Portals

- **Customer:** public discovery, customer authentication, booking and payment flow, account/stay passport and cancellation requests.
- **Hotel partner:** partner registration/application, property review status, inventory and room operations, booking actions, housekeeping and cancellation review.
- **Super Admin:** hotel and booking oversight, cancellation approvals, refund operations and provider reconciliation.

The portals currently live in one Next.js application under separate route groups. Separate subdomains can be configured after deployment and domain verification; they are not provisioned by this repository.

## Technology

- Next.js 15 App Router, React 19 and TypeScript
- Supabase Auth, PostgreSQL, Row Level Security and Realtime
- Razorpay Orders, payment verification, signed webhooks and refund reconciliation
- GitHub Actions for Deno security tests, TypeScript validation and production build

## Local development

1. Copy `.env.example` to `.env.local`.
2. Set the Supabase public URL and publishable key.
3. Install dependencies and run the development server:

```bash
npm install
npm run dev
```

Useful checks:

```bash
npx tsc --noEmit
npm run build
deno test --allow-read supabase/functions/razorpay-payments/security_test.ts\ndeno test --allow-read supabase/functions/razorpayx-payout-transfer/security_test.ts
```

## Supabase configuration

Set the following Edge Function secrets in Supabase (never expose these in browser variables):

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `RAZORPAY_KEY_ID`
- `RAZORPAY_KEY_SECRET`
- `RAZORPAY_WEBHOOK_SECRET`

Configure the Razorpay webhook endpoint:

`https://<project-ref>.supabase.co/functions/v1/razorpay-payments/webhook`

Subscribe to the payment and refund events handled by the function: `payment.captured`, `payment.failed`, `refund.processed`, and `refund.failed`.

Apply database migrations in numeric order. The migration history in this branch includes the booking, inventory, role/RLS, payment, cancellation, refund and reconciliation changes. Do not run a migration twice manually if the Supabase migration ledger already records it.

## Applied production migrations

The connected Supabase project has these additional migrations recorded as applied:

- `20261231190908_fix_rls_policy_recursion` — removes recursive hotel/booking RLS evaluation.
- `20261231191255_add_superadmin_staff_roles` — adds operational staff roles.
- `20261231191302_superadmin_control_plane_schema` — adds the Super Admin control-plane tables and policies.

The migration filenames in this repository must retain these exact version prefixes. Do not manually reapply them when syncing the project.

## Security model

- Authorization is based on trusted database role records, not user-editable profile metadata.
- Hotel-scoped partner access must be constrained to the partner's approved hotel/team membership.
- The Super Admin role is global and restricted; customer/partner sessions must not be able to self-assign privileged roles.
- Payment confirmation is based on provider verification and signed server-side webhook events, not browser success callbacks.
- Refund creation is idempotent and refund completion/failure is reconciled from provider events or an authenticated Super Admin reconciliation request.
- Refund operations are not directly exposed to anon/authenticated table access; privileged database RPCs are restricted to service role or explicitly guarded admin RPCs.
- Keep service-role and Razorpay secrets only in trusted server-side secret stores.

## Operational release checklist

The repository build and security unit tests do not by themselves prove production readiness. Before accepting live bookings:

1. Confirm every migration is recorded as applied on the intended Supabase project.
2. Configure and verify Supabase Auth site URL, redirect allow-list, email delivery and production domains.
3. Configure Razorpay test credentials and webhook secret; verify payment success/failure, duplicate webhook delivery, late capture after hold expiry, full refund, failed refund and provider reconciliation in test mode.
4. Test concurrent booking attempts for the same room/date and confirm inventory holds prevent overlapping reservations.
5. Test customer, partner, hotel-staff and Super Admin permissions with separate accounts, including cross-hotel access denial.
6. Configure Vercel project/environment variables and production domain mapping, then verify the production deployment and smoke-test each portal.
7. Configure backups, monitoring, rate limits, email/SMS notifications, privacy/terms/refund policy and operational support contacts.

## Current limitations / external prerequisites

- No real Razorpay sandbox end-to-end transaction has been performed by this repository automation.
- No automated multi-user concurrency test against a disposable Supabase database is included in the current CI workflow.
- Production deployment, custom-domain routing, DNS and provider credentials must be configured in the respective accounts; a successful GitHub build is not proof that these are live.
- Hotel listings, prices, availability and partner data must be populated and verified before public launch.
- Production support policies, payment settlement, taxes/invoicing and legal compliance require business-side configuration.

Never commit credentials, customer data, access tokens or service-role keys.


### Additional Edge Function secrets for payouts and email

Configure these only after the corresponding provider accounts are approved. Keep all values in Supabase Edge Function secrets; never use them as `NEXT_PUBLIC_*` variables.

RazorpayX:
- `RAZORPAYX_KEY_ID`
- `RAZORPAYX_KEY_SECRET`
- `RAZORPAYX_ACCOUNT_NUMBER` (16-digit debit account number)
- `RAZORPAYX_PAYOUT_MODE` (`IMPS`, `NEFT` or `RTGS`)
- `RAZORPAYX_PAYOUT_WEBHOOK_SECRET` (dedicated webhook secret, not the API key secret)

Email:
- `RESEND_API_KEY`
- `EMAIL_FROM` (verified sender identity)
- `EMAIL_DISPATCH_SECRET` (high-entropy secret shared only with the invoice function and email dispatcher)

Site:
- `SITE_URL` (canonical HTTPS application URL)
- `SITE_ORIGIN` (exact allowed browser origin)

The `razorpayx-payout-transfer` Edge Function is deployed to the connected Supabase project (ACTIVE, version 1). Do not expose it to public users. Its handler verifies a signed-in global Super Admin before preparing and submitting a transfer. Configure and verify RazorpayX test credentials before any payout attempt; no real or test payout has yet been executed. The payout webhook is a separate unauthenticated provider callback and must continue to verify the RazorpayX HMAC signature and event ID.

Email dispatch is a protected internal endpoint using `EMAIL_DISPATCH_SECRET`; configure a scheduled invocation or an authenticated internal trigger and verify delivery in a controlled inbox. A queued email is not proof of delivery.

### Booking hold concurrency integration

A staging-only test is available as:

```bash
npm run test:booking-concurrency
```

It requires the disposable staging customer token, hotel, room, rate plan and future check-in environment variables listed in the test source. Set `FIXMYSTAY_BOOKING_CONCURRENCY_CONFIRMED=true` only after confirming the target room/time is disposable. It creates one booking hold and leaves it for normal expiry; do not run it against production.
