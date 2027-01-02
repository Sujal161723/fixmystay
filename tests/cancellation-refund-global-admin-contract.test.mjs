import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const migration = await readFile(new URL("../supabase/migrations/20270102230000_require_global_super_admin_for_cancellation_refunds.sql", import.meta.url), "utf8");

test("cancellation refund preparation requires a global Super Admin role", () => {
  assert.match(migration, /ur\.role::text = 'super_admin' and ur\.hotel_id is null/);
  assert.match(migration, /Global Super Admin access required/);
  assert.match(migration, /where id = p_cancellation_request_id for update/);
  assert.match(migration, /'cancel_' \|\| replace\(v_request\.id::text, '-', ''\)/);
});
