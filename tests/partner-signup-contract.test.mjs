import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const action = await readFile(new URL("../app/actions/partner-signup.ts", import.meta.url), "utf8");
const page = await readFile(new URL("../app/partner/signup/page.tsx", import.meta.url), "utf8");
const confirmation = await readFile(new URL("../app/auth/confirm/route.ts", import.meta.url), "utf8");
const dashboard = await readFile(new URL("../app/partner/dashboard/page.tsx", import.meta.url), "utf8");

test("partner signup form is wired to a dedicated server action", () => {
  assert.match(page, /from "@\/app\/actions\/partner-signup"/);
  assert.match(page, /action=\{partnerSignup\}/);
  assert.match(page, /name="name"/);
  assert.match(page, /name="phone"/);
  assert.match(page, /name="email"/);
  assert.match(page, /name="password"/);
});

test("partner signup validates identity fields and uses a safe request origin", () => {
  assert.match(action, /\^\[6-9\]\\d\{9\}\$/);
  assert.match(action, /password\.length < 8/);
  assert.match(action, /password\.length > 72/);
  assert.match(action, /new URL\(origin\)/);
  assert.match(action, /parsed\.protocol !== "https:"/);
});

test("partner email confirmation returns the new account to its partner dashboard", () => {
  assert.match(action, /emailRedirectTo: .*\/auth\/confirm\?next=%2Fpartner%2Fdashboard/);
  assert.match(action, /account_type: "hotel_partner"/);
  assert.match(confirmation, /exchangeCodeForSession\(code\)/);
  assert.match(confirmation, /verifyOtp\(\{ token_hash: tokenHash, type \}\)/);
});

test("partner signup handles duplicate email and confirmation-disabled projects", () => {
  assert.match(action, /data\.user\.identities\?\.length === 0/);
  assert.match(action, /if \(data\.session\) redirect\("\/partner\/dashboard"\)/);
  assert.match(action, /\/auth\/check-email\?type=partner/);
});

test("a verified new partner can open the onboarding dashboard before hotel approval", () => {
  assert.match(dashboard, /if \(!hotel\)/);
  assert.match(dashboard, /href="\/partner\/apply"/);
  assert.match(dashboard, /Your partner account is active/);
});
