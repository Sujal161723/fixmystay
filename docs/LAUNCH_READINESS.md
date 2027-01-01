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
