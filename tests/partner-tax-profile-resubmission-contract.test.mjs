import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const migration = await readFile(new URL("../supabase/migrations/20270102200000_reverify_partner_tax_documents_on_profile_resubmission.sql", import.meta.url), "utf8");

test("resubmitting a partner tax profile invalidates prior approved document reviews", () => {
  assert.match(migration, /on conflict\(hotel_id\) do update/i);
  assert.match(migration, /verification_status='pending'/i);
  assert.match(migration, /update public\.hotel_partner_tax_documents/i);
  assert.match(migration, /where tax_profile_id=v_id and verification_status='approved'/i);
  assert.match(migration, /reviewed_by=null/i);
  assert.match(migration, /reviewed_at=null/i);
  assert.match(migration, /requires re-review/i);
});
