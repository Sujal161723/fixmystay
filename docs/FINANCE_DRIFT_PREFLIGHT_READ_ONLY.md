# Finance migration drift preflight (read-only)

This preflight checks the four finance/payment functions that were previously found to differ between production and the repository. It is a catalog inspection only: it does not execute migrations, alter grants, modify data, or mark migration versions as applied.

## How to use

1. Open the SQL editor for the intended Supabase project.
2. Confirm the project name and reference before running anything.
3. Paste/run the query in `docs/FINANCE_DRIFT_PREFLIGHT_READ_ONLY.sql`.
4. Save the returned rows with the project reference and timestamp.
5. Run it once against production for a fresh drift snapshot, and later against staging after the reviewed migrations have been replayed there.
6. Compare each function's `result` column. Any FAIL blocks release review.

The expected privilege pattern is service-role-only for the payout webhook and refund webhook functions. The reassignment RPC is expected to be callable by authenticated users at the grant layer because its function body enforces Super Admin identity. The trigger function's effective invocation is through its trigger, not direct client execution.

## Important limitations

- This checks selected function definition fragments and role grants; it does not prove full SQL equivalence, trigger wiring, table constraints, RLS correctness, or runtime behavior.
- A PASS is not a substitute for actual staging regression scenarios.
- The production migration ledger remains unreconciled. Do not run `supabase db push`, manually insert migration history rows, or deploy these migrations to production based on this preflight.
- The query assumes the Supabase application roles `anon`, `authenticated`, and `service_role` exist.


## Production baseline captured

The query was run read-only against the connected production FixMyStay project on 2 January 2027. All four function definitions returned `FAIL: function missing or expected safeguard absent`:

- `sync_refund_recovery_on_payout_settlement()`: missing the paid-to-failed recovery reopening branch.
- `admin_reassign_failed_refund_recovery(uuid,uuid)`: still mutates the old failed payout and lacks the repository's positive-net guard.
- `razorpayx_process_payout_webhook(text,text,jsonb)`: lacks the amount, currency, merchant-reference and strict beneficiary snapshot checks.
- `webhook_mark_razorpay_refund_processed(text,text,bigint,text)`: duplicate refund IDs are not bound to the same refund operation and payment attempt.

The privilege pattern for the two service-role webhook functions was correct in production during this check: the 4-argument refund function and payout webhook function were executable by `service_role`, but not by `anon` or `authenticated`. The reassignment RPC was executable by `authenticated` and not by `anon`; its function body is responsible for enforcing Super Admin identity.

These four FAIL results are expected and confirm the previously recorded production drift. They are not evidence that the query itself failed. No production changes were made.
