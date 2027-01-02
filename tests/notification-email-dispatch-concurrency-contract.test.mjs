import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);
const migration = await readFile(new URL("supabase/migrations/20270104100000_atomic_notification_email_claims.sql", root), "utf8");
const edge = await readFile(new URL("supabase/functions/notification-email-dispatch/index.ts", root), "utf8");
const adminPage = await readFile(new URL("app/admin/notifications/page.tsx", root), "utf8");
const adminActions = await readFile(new URL("app/actions/admin-notifications.ts", root), "utf8");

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


test("dispatcher allows five claimed attempts before terminal failure", () => {
  // claim_notification_email_batch increments attempts before returning a job.
  assert.match(edge, /const terminal = job\.attempts >= 5/);
  assert.doesNotMatch(edge, /const terminal = job\.attempts \+ 1 >= 5/);
});

test("retry backoff is based on the already-incremented attempt count", () => {
  assert.match(edge, /2 \*\* Math\.max\(0, job\.attempts - 1\)/);
});


test("Super Admin email queue view shows bounded delivery status and failed-job context", () => {
  assert.match(adminPage, /from\("notification_email_outbox"\)/);
  assert.match(adminPage, /order\("updated_at",\{ascending:false\}\)\.limit\(100\)/);
  assert.match(adminPage, /emailCounts\.queued/);
  assert.match(adminPage, /emailCounts\.sending/);
  assert.match(adminPage, /emailCounts\.sent/);
  assert.match(adminPage, /emailCounts\.failed/);
  assert.match(adminPage, /j\.last_error/);
  assert.match(adminPage, /emailError&&/);
});

test("failed email recovery remains restricted to a verified Super Admin", () => {
  assert.match(adminActions, /retryFailedNotificationEmails/);
  assert.match(adminActions, /eq\("role","super_admin"\)/);
  assert.match(adminActions, /rpc\("admin_retry_failed_notification_emails"\)/);
});
