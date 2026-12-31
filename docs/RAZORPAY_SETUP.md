# Razorpay payment setup (FIXMYSTAY)

The integration creates Razorpay Orders on the server and confirms bookings only from a valid `payment.captured` webhook. Browser checkout success is not treated as confirmation.

## Supabase Edge Function secrets

Set these in Supabase Dashboard → Edge Functions → Secrets:

- `RAZORPAY_KEY_ID`: Razorpay Key ID (test key first)
- `RAZORPAY_KEY_SECRET`: matching Razorpay Key Secret
- `RAZORPAY_WEBHOOK_SECRET`: a strong secret configured for the webhook
- `SITE_ORIGIN`: exact customer site origin (for example, your verified Vercel domain)

Supabase provides `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` to the function runtime.

## Razorpay webhook

In Razorpay Dashboard → Webhooks, configure:

`https://qwdyrerqxcpekxweeopk.supabase.co/functions/v1/razorpay-payments/webhook`

Subscribe to **payment.captured** only. Use the same value for `RAZORPAY_WEBHOOK_SECRET`. Do not expose it in the browser or commit it.

## Important

- Start with Razorpay Test Mode credentials.
- A captured payment received after the 10-minute booking hold expires is marked `refund_required`; it is not silently confirmed.
- The webhook is idempotent for repeated delivery of the same captured payment.
- Do not switch to Live Mode until merchant KYC, refund handling, webhook delivery, and end-to-end test payments are verified.
