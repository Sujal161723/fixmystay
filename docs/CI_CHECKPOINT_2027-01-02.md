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
