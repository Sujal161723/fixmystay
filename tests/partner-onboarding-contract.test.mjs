import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const action = await readFile(new URL("../app/actions/partner-kyc.ts", import.meta.url), "utf8");
const page = await readFile(new URL("../app/partner/kyc/page.tsx", import.meta.url), "utf8");

test("property review submission requires latest approved versions of all three mandatory KYC documents", () => {
  assert.match(action, /const required=\["business_registration","owner_identity","address_proof"\]/);
  assert.match(action, /docs\?\.find\(doc=>doc\.document_type===type\)/);
  assert.match(action, /latest\?\.verification_status!=="approved"/);
  assert.match(action, /latest version of every required document must be approved/i);
});

test("partner KYC page explains that upload does not equal approval or publication", () => {
  assert.match(page, /Document approval and property activation are separate checks/);
  assert.match(page, /listing review/);
  assert.match(page, /Submit property for admin review/);
});
