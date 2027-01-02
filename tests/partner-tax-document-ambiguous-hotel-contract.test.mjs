import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const migration = await readFile(new URL("../supabase/migrations/20270102210002_fail_closed_ambiguous_partner_tax_document_hotel.sql", import.meta.url), "utf8");

test("tax document RPC rejects ambiguous owner and staff hotel assignments", () => {
  assert.match(migration, /select count\(\*\) into v_match_count from public\.hotels h where h\.owner_user_id=auth\.uid\(\)/);
  assert.match(migration, /if v_match_count>1 then[\s\S]*Multiple owned properties found/);
  assert.match(migration, /count\(distinct ur\.hotel_id\)/);
  assert.match(migration, /Multiple property assignments found/);
  assert.match(migration, /private\.is_hotel_partner\(v_hotel_id\)/);
  assert.match(migration, /split_part\(p_storage_path,'\/',1\)<>v_hotel_id::text/);
});
