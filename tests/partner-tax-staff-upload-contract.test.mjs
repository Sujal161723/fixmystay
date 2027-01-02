import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const action = await readFile(new URL("../app/actions/partner-tax-documents.ts", import.meta.url), "utf8");
const migration = await readFile(new URL("../supabase/migrations/20270102210001_allow_partner_staff_tax_document_uploads.sql", import.meta.url), "utf8");

test("assigned hotel staff can upload and read private partner tax documents", () => {
  assert.match(action, /\.in\("role",\["hotel_owner","hotel_staff"\]\)/);
  assert.match(action, /Multiple%20property%20assignments/);
  assert.match(migration, /Hotel owners read own private KYC files/);
  assert.match(migration, /Hotel owners upload private KYC files/);
  assert.equal((migration.match(/storage\\.objects\\.name/g) ?? []).length, 2);
  assert.match(migration, /ur\.role in \('hotel_owner','hotel_staff'\)/);
  assert.match(migration, /where ur\.user_id=auth\.uid\(\) and ur\.role in \('hotel_owner','hotel_staff'\)/);
  assert.match(migration, /private\.is_hotel_partner\(v_hotel_id\)/);
  assert.match(migration, /split_part\(p_storage_path,'\/',1\)<>v_hotel_id::text/);
});
