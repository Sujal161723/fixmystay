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
