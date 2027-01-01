# RazorpayX Payout Webhook Setup

The deployed Supabase Edge Function is:

`https://qwdyrerqxcpekxweeopk.supabase.co/functions/v1/razorpayx-payout-webhook`

## Required secret

Create a dedicated webhook secret in RazorpayX and configure the same value as the Supabase Edge Function secret:

`RAZORPAYX_PAYOUT_WEBHOOK_SECRET`

Do not reuse `RAZORPAYX_KEY_SECRET`. The webhook secret is separate from the API key secret.

Example using the Supabase CLI (run locally; never commit the value):

```bash
supabase secrets set RAZORPAYX_PAYOUT_WEBHOOK_SECRET="your-generated-webhook-secret" --project-ref qwdyrerqxcpekxweeopk
```

## RazorpayX Dashboard

1. Open My Account & Settings → Developer Controls → Webhooks.
2. Add the endpoint URL above.
3. Set the webhook secret to the same value configured in Supabase.
4. Subscribe to: `payout.pending`, `payout.queued`, `payout.initiated`, `payout.processed`, `payout.failed`, `payout.reversed`, `payout.rejected`, and `payout.updated`.
5. Save and send test events in Test mode before enabling live payouts.

Subscribe to both `payout.failed` and `payout.reversed`; the provider documents that failed payouts may otherwise be represented as reversed events.

## Receiver safeguards

- Verifies `X-Razorpay-Signature` against the exact raw request bytes using HMAC-SHA256 before parsing.
- Requires `x-razorpay-event-id` and deduplicates it with a database unique key.
- Persists only payout identifiers, state, UTR and limited status details; it does not store the complete provider payload.
- Matches events using the immutable `reference_id` snapshot and checks the provider payout ID.
- Ignores stale/out-of-order state changes; a processed payout is not marked paid until a UTR is available.
- Records unmatched/rejected events for Super Admin review in Finance → RazorpayX webhook audit.

## Production readiness

The webhook receiver is deployed, but it will return HTTP 503 until `RAZORPAYX_PAYOUT_WEBHOOK_SECRET` is configured. Do not send live payouts until Test-mode webhook verification and the separate RazorpayX payout API configuration/IP allowlisting are complete.
