import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const migration = await readFile(new URL("../supabase/migrations/20270102220000_restrict_partner_staff_kyc_storage_to_tax.sql", import.meta.url), "utf8");

test("assigned hotel staff can access only the tax folder in private KYC storage", () => {
  assert.equal((migration.match(/alter policy/g) ?? []).length, 2);
  assert.match(migration, /ur\.role='hotel_staff' and \(storage\.foldername\(storage\.objects\.name\)\)\[2\]='tax'/);
  assert.match(migration, /split_part\(p_storage_path,'\/',2\)<>'tax'/);
  assert.match(migration, /Multiple owned properties found/);
  assert.match(migration, /Multiple property assignments found/);
  assert.match(migration, /private\.is_hotel_partner\(v_hotel_id\)/);
});
