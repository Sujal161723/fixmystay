import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);
const migration = await readFile(new URL("supabase/migrations/20270104100000_atomic_notification_email_claims.sql", root), "utf8");
const edge = await readFile(new URL("supabase/functions/notification-email-dispatch/index.ts", root), "utf8");

test("email batch claims are atomic and skip rows leased by other workers", () => {
  assert.match(migration, /for update skip locked/i);
  assert.match(migration, /status='sending'/);
  assert.match(migration, /attempts=o\.attempts\+1/);
  assert.match(migration, /grant execute on function public\.claim_notification_email_batch\(integer\) to service_role/i);
});

test("dispatcher claims jobs through one RPC rather than read-then-patch races", () => {
  assert.match(edge, /rpc\/claim_notification_email_batch/);
  assert.match(edge, /p_limit: 50/);
  assert.doesNotMatch(edge, /status=eq\.queued/);
});

test("Resend requests use a stable outbox-based idempotency key", () => {
  assert.match(edge, /Idempotency-Key/);
  assert.match(edge, /fixmystay-email-\$\{job\.id\}/);
});

test("dispatcher authenticates with a dedicated secret and does not expose queue to clients", () => {
  assert.match(edge, /x-dispatch-secret/);
  assert.match(edge, /EMAIL_DISPATCH_SECRET/);
  assert.match(migration, /from public,anon,authenticated/);
});
