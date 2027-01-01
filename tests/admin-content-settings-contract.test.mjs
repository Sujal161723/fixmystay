import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const cms = await readFile(new URL("../app/actions/admin-cms.ts", import.meta.url), "utf8");
const cmsPage = await readFile(new URL("../app/admin/cms/page.tsx", import.meta.url), "utf8");
const settings = await readFile(new URL("../app/actions/admin-settings.ts", import.meta.url), "utf8");
const settingsPage = await readFile(new URL("../app/admin/settings/page.tsx", import.meta.url), "utf8");

test("CMS mutations require a Super Admin and validate content payload and publication window", () => {
  assert.match(cms, /eq\("role",\s*"super_admin"\)/);
  assert.match(cms, /JSON\.parse\(payloadText\)/);
  assert.match(cms, /Array\.isArray\(parsed\)/);
  assert.match(cms, /expiresMs<=startsMs/);
  assert.match(cms, /\["banner","offer","featured_city","announcement"\]/);
});

test("CMS create, update and delete operations are audited and refresh public content", () => {
  assert.match(cms, /cms_block_created/);
  assert.match(cms, /cms_block_updated/);
  assert.match(cms, /cms_block_deleted/);
  assert.match(cms, /admin_audit_logs/);
  assert.match(cms, /revalidatePath\("\/"\)/);
  assert.match(cmsPage, /saveCmsBlock/);
  assert.match(cmsPage, /deleteCmsBlock/);
});

test("platform settings and commercial terms enforce bounded inputs and Super Admin access", () => {
  assert.match(settings, /eq\("role",\s*"super_admin"\)/);
  assert.match(settings, /commission>100/);
  assert.match(settings, /fee>100/);
  assert.match(settings, /monthly_subscription_rupees/);
  assert.match(settings, /effective_from/);
  assert.match(settingsPage, /savePlatformSetting/);
  assert.match(settingsPage, /saveCommercialTerms/);
});

test("featured slots only target approved hotels and require a valid positive time window", () => {
  assert.match(settings, /eq\("status","approved"\)/);
  assert.match(settings, /Date\.parse\(end\)<=Date\.parse\(start\)/);
  assert.match(settings, /hotel_featured_slots/);
  assert.match(settingsPage, /createFeaturedSlot/);
});
