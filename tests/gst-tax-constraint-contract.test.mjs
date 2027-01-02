import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const migration = await readFile(
  new URL("../supabase/migrations/20270102150002_add_nonnegative_gst_invoice_credit_note_tax_checks.sql", import.meta.url),
  "utf8",
);

test("GST invoices and credit notes reject negative tax components", () => {
  assert.match(migration, /partner_commission_invoice_tax_components_nonnegative/);
  assert.match(migration, /cgst_paise>=0 and sgst_paise>=0 and igst_paise>=0 and total_tax_paise>=0/);
  assert.match(migration, /partner_commission_credit_note_tax_components_nonnegative/);
  assert.match(migration, /cgst_reduction_paise>=0 and sgst_reduction_paise>=0 and igst_reduction_paise>=0 and total_tax_reduction_paise>=0/);
});

test("credit notes cannot mix IGST with CGST or SGST", () => {
  assert.match(migration, /partner_commission_credit_note_tax_split_check/);
  assert.match(migration, /igst_reduction_paise=0 and cgst_reduction_paise>=0 and sgst_reduction_paise>=0/);
  assert.match(migration, /cgst_reduction_paise=0 and sgst_reduction_paise=0 and igst_reduction_paise>=0/);
});
