import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const customerPage = await readFile(new URL("../app/account/support/page.tsx", import.meta.url), "utf8");
const adminPage = await readFile(new URL("../app/admin/support/page.tsx", import.meta.url), "utf8");
const adminAction = await readFile(new URL("../app/actions/admin-support.ts", import.meta.url), "utf8");
const migration = await readFile(new URL("../supabase/migrations/20270104000000_distinguish_customer_and_staff_support_replies.sql", import.meta.url), "utf8");

test("customer support timeline distinguishes the customer's own replies from staff replies", () => {
  assert.match(customerPage, /message_type.*customer_reply.*staff_reply/);
  assert.match(customerPage, /m\.author_user_id===userId\?"Your reply":"FIXMYSTAY support"/);
  assert.match(migration, /message_type in \('customer_reply', 'staff_reply'\)/);
  assert.doesNotMatch(migration, /message_type in \([^)]*internal_note/);
});

test("admin support replies are explicitly staff replies and internal notes remain private", () => {
  assert.match(adminAction, /\["internal_note","staff_reply"\]/);
  assert.match(adminPage, /value="staff_reply"/);
  assert.match(adminPage, /Internal note/);
  assert.match(migration, /'internal_note'::text, 'customer_reply'::text, 'staff_reply'::text/);
});
