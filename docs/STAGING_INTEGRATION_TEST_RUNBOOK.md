# FixMyStay staging integration test runbook

Last updated: 2 January 2027

This runbook is for disposable staging resources only. The integration tests make real requests to the Supabase project in `SUPABASE_URL`; the staging guard refuses to run unless the target is explicitly identified and differs from the configured production project.

## Safety rules

- Never point these tests at production. Do not use production Supabase URLs, anon keys, service-role keys, customer tokens, booking IDs, or Razorpay live credentials.
- Use a dedicated staging Supabase project and a disposable staging customer account.
- Keep `SUPABASE_SERVICE_ROLE_KEY` only in a trusted local environment or protected CI secret. Never put it in browser code, source control, screenshots, logs, or a chat message.
- Set `RAZORPAY_TEST_MODE_CONFIRMED=true` only after the deployed staging `razorpay-payments` function is configured with Razorpay Test Mode credentials. The test checks that checkout returns an `rzp_test_` key ID.
- Do not run the booking test on a room/date used by another tester. It deliberately creates one winning hold and leaves it to expire naturally; allow the configured hold-expiry job to clear it before reusing that exact slot.

## Required environment variables

Set these in a trusted staging-only shell or protected CI environment. Do not commit actual values.

### Shared

| Variable | Purpose |
| --- | --- |
| `FIXMYSTAY_TEST_ENVIRONMENT=staging` | Explicit opt-in to staging |
| `FIXMYSTAY_STAGING_PROJECT_REF` | Supabase project reference for staging |
| `FIXMYSTAY_PRODUCTION_PROJECT_REF` | Production project reference, used only to prove it is different |
| `SUPABASE_URL` | Must be exactly `https://<staging-project-ref>.supabase.co` |
| `SUPABASE_ANON_KEY` | Staging anon/publishable key |
| `SUPABASE_SERVICE_ROLE_KEY` | Staging service-role key, used only to verify persisted test rows |
| `FIXMYSTAY_TEST_CUSTOMER_ACCESS_TOKEN` | Access token for the disposable staging customer |

### Booking-hold concurrency

- `FIXMYSTAY_BOOKING_CONCURRENCY_CONFIRMED=true`
- `FIXMYSTAY_TEST_HOTEL_ID`
- `FIXMYSTAY_TEST_ROOM_ID`
- `FIXMYSTAY_TEST_RATE_PLAN_ID`
- `FIXMYSTAY_TEST_CHECK_IN` — future ISO-8601 timestamp for an unused staging slot

The hotel must be approved and have an active, ready room and active matching rate plan. The customer must be authenticated. The test sends eight concurrent hold requests and expects exactly one successful hold and exactly one matching persisted booking row.

### Razorpay checkout concurrency

- `RAZORPAY_TEST_MODE_CONFIRMED=true`
- `FIXMYSTAY_TEST_BOOKING_ID` — a disposable staging booking owned by the staging customer and eligible for checkout

The staging Edge Function must have Razorpay Test Mode secrets configured. The test sends concurrent checkout requests, expects a single reusable Razorpay order, checks that the returned key ID is a test key, and verifies exactly one persisted payment attempt.

## Run commands

From the repository root, after setting the environment variables in the trusted staging shell:

```bash
npm run test:booking-concurrency
npm run test:razorpay-concurrency
```

A skipped test means the required staging configuration or explicit confirmation flag was absent. A skipped result is not a pass. A passing result is evidence for that specific disposable fixture only; retain the CI run and sanitized result output with the release evidence.

## Before and after the run

1. Confirm the staging project reference and production project reference are both correct and different.
2. Confirm the staging hotel, room, rate plan and customer are disposable and approved for test use.
3. Confirm the booking slot is unused and the staging hold-expiry job is active.
4. Configure Razorpay Test Mode only in the staging Edge Function secrets before running checkout tests.
5. Run booking concurrency first. Wait for the winning hold to expire naturally before reusing the room/time slot.
6. Create or identify a separate disposable staging booking for the Razorpay checkout test.
7. Review the persisted booking/payment-attempt rows in staging and redact customer details and credentials from any saved logs.
8. Never enable public paid bookings based only on these tests; refund, webhook ordering, payouts, invoices, email delivery, hosting and business sign-offs remain separate release gates.
