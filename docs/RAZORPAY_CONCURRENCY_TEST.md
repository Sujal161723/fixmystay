# Razorpay checkout concurrency integration test

This is a real Supabase Edge Function + Razorpay **Test Mode** integration test. It creates a provider order and a payment-attempt record for the supplied booking, so it is intentionally separate from ordinary CI.

## Safe prerequisites
1. Use a non-production Supabase project and a dedicated test customer.
2. Create one payable booking in `hold` state for that customer, with a valid, unexpired inventory hold.
3. Confirm the deployed `razorpay-payments` Edge Function has Razorpay Test Mode keys (`RAZORPAY_KEY_ID` beginning with `rzp_test_`) and the corresponding test secret.
4. Obtain a current access token for the booking's customer. Never commit tokens or service-role keys.
5. Confirm the booking is disposable test data. The test creates a Razorpay test order and a local `payment_attempts` row; it does not capture a payment or cancel the booking.

## Run
Set `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `FIXMYSTAY_TEST_CUSTOMER_ACCESS_TOKEN`, `FIXMYSTAY_TEST_BOOKING_ID`, and `RAZORPAY_TEST_MODE_CONFIRMED=true` in a secure shell or CI secret store.

```bash
npm run test:razorpay-concurrency
```

The test sends eight simultaneous checkout requests, retries while the winning request is creating its order, then sends three more requests. It asserts that every successful response reuses one order ID and exactly one matching payment attempt exists in Supabase.

Without explicit Test Mode confirmation and all credentials, Node marks the integration test as skipped. A skipped test is not a pass and must not be reported as verified.