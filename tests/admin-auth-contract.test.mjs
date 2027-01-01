import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const auth = await readFile(new URL("../app/actions/auth.ts", import.meta.url), "utf8");
const dashboard = await readFile(new URL("../app/admin/dashboard/page.tsx", import.meta.url), "utf8");
const controlCenter = await readFile(new URL("../app/admin/control-center/page.tsx", import.meta.url), "utf8");

test("admin login accepts only the dedicated super_admin role", () => {
  assert.match(auth, /adminLogin\(formData: FormData\)[\s\S]*?signInAndCheckRole\(formData, \["super_admin"\]/);
  assert.doesNotMatch(auth, /adminLogin\(formData: FormData\)[\s\S]*?signInAndCheckRole\(formData, \["admin",\s*"super_admin"\]/);
});

test("admin dashboard independently verifies super_admin role", () => {
  assert.match(dashboard, /\.eq\("role",\s*"super_admin"\)/);
  assert.match(dashboard, /Super%20Admin%20access%20required/);
});

test("super-admin control center independently verifies super_admin role", () => {
  assert.match(controlCenter, /\.eq\("role","super_admin"\)/);
  assert.match(controlCenter, /Super%20Admin%20access%20required/);
});
