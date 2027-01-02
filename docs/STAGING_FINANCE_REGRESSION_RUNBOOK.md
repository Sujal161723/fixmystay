# FixMyStay staging finance regression runbook

Last updated: 2 January 2027

## Purpose

Validate four finance/payment integrity fixes and the stricter RazorpayX beneficiary check in an isolated staging database before any production release.

This is a test plan, not permission to deploy. The production migration ledger and repository history are not yet fully reconciled. Do not run `supabase db push` against production or staging until the staging baseline has been identified and migration replay order reviewed.

## Safety prerequisites

- Use a dedicated disposable Supabase staging project. Verify its project ref differs from production.
- Do not use production credentials, payment IDs, booking IDs, hotel IDs, bank details, or customer data.
- Use Razorpay Test Mode only. Never send real payouts or refunds during these tests.
- Take a staging database backup/snapshot before replay.
- Confirm the exact schema baseline and applied migration history. If staging is not a clean disposable project or its baseline differs from the repository, stop and rebuild/reconcile it rather than marking migrations applied manually.
- Keep service-role credentials in a trusted staging environment only; never commit or share them.
- Record test run IDs, sanitized SQL outputs, and pass/fail evidence.

## Migration candidates under test

Apply only after the staging baseline is verified and the migrations are reviewed in dependency order:

1. `20270104110000_reopen_refund_recovery_after_payout_reversal.sql`
2. `20270104140000_validate_razorpayx_payout_webhook_identity.sql`
3. `20270104150000_reassign_refund_recovery_without_mutating_failed_payout.sql`
4. `20270104160000_bind_duplicate_refund_ids_to_original_payment.sql`

The payout webhook migration now requires the webhook's `fund_account_id` and the transfer snapshot's `fund_account_id` to both be present and equal. A missing beneficiary identity is a rejection, not a pass.

## Regression scenarios

### A. Refund recovery after payout reversal

Create a disposable hotel payout with an attached refund recovery adjustment.

1. Simulate the payout transitioning from approved/processing to paid using a staging-only provider fixture.
2. Verify the linked recovery adjustment becomes `collected`.
3. Simulate the provider reversal and payout transition from paid to failed.
4. Verify the recovery adjustment returns to `attached`.
5. Verify no unrelated payout's recovery adjustment changes.

Expected: only the adjustment attached to the reversed payout is reopened.

### B. Reassign recovery without mutating failed payout

Prepare a failed payout with an attached, uncollected recovery and a later draft payout for the same hotel.

1. Snapshot the failed payout's amount fields, notes, and approved amount fields.
2. Reassign the recovery to the future draft as Super Admin.
3. Verify the failed payout's amount fields and approved snapshot are unchanged.
4. Verify the future draft's adjustment decreases by the recovery amount and remains positive.
5. Verify the recovery now targets the new draft and an audit row is written.
6. Verify partner, customer, support, and non-Super-Admin users cannot execute the reassignment.

Negative cases: collected adjustment, non-failed old payout, different-hotel target, non-draft target, target period not after the old payout, and a new payout that would become non-positive.

Expected: only a valid Super Admin reassignment succeeds; all negative cases are rejected without partial writes.

### C. RazorpayX payout webhook identity and amount checks

Use one disposable payout transfer operation with a known merchant reference, provider payout ID, amount, INR currency, and fund-account snapshot.

Run one valid event and then independent negative events:

- Missing merchant reference and provider payout ID.
- Merchant reference resolving to a different transfer than provider payout ID.
- Provider payout ID mismatch.
- Missing amount, malformed amount, or amount mismatch.
- Missing currency or non-INR/mismatched currency.
- Missing `fund_account_id`.
- Database fund-account snapshot missing.
- Fund-account mismatch.
- Duplicate event ID.
- Stale status update after a terminal state.

Expected: valid identity and matching financial fields may proceed. Each mismatch is rejected before payout state changes. Missing beneficiary identity is rejected. Duplicate and stale events remain idempotent and do not regress payout state.

### D. Duplicate Razorpay refund ID binding

Create two distinct staging refund operations/payment attempts and corresponding ledger entries.

1. Replay the same provider refund ID, amount, refund operation, and payment attempt.
2. Replay the same provider refund ID with a different amount.
3. Replay the same provider refund ID with a different refund operation.
4. Replay the same provider refund ID with a different payment attempt.
5. Replay the same provider event ID.

Expected: only an exact duplicate of the original refund ID/amount/operation/payment is idempotent. Any cross-operation, cross-payment, or amount mismatch raises an error and must not create a second ledger entry or mutate another booking.

## Verification after each scenario

- Compare payout status, provider transfer operation status, refund recovery status, refund ledger rows, and admin audit rows.
- Confirm rejected webhook events are retained with a clear rejection reason.
- Confirm no duplicate refund ledger entries or unintended payout amount changes.
- Confirm all test records belong to the staging project and are clearly marked as disposable.
- Save sanitized query results and CI run links as release evidence.

## CI and release gate

Run:

```bash
npm run lint
node --test tests/payout-transfer-reconciliation-contract.test.mjs tests/cancellation-refund-workflow-contract.test.mjs
npm run test:staging-guard
npm run build
```

Static contract tests prove only that expected SQL safeguards are present in repository files. They do not prove PostgreSQL behavior. The staging scenarios above must pass against the actual disposable database before release review.

## Stop conditions

Stop and do not deploy if:

- Staging migration history cannot be reconciled to its schema baseline.
- Any migration fails or requires manual history edits.
- A negative webhook case changes payout state.
- Refund recovery is not reopened exactly once after a reversal.
- Reassignment changes a failed payout's historical amount.
- A duplicate refund ID can be bound to another payment or refund operation.
- Any test reaches production or uses live Razorpay credentials.

Production deployment requires separate explicit approval after staging evidence and the migration-history reconciliation are reviewed. No production changes are authorized by this runbook.
