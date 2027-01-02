import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const homepage = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");

test("homepage distinguishes inventory query failures from genuinely empty inventory", () => {
  assert.match(homepage, /error: hotelsError/);
  assert.match(homepage, /error: ratesError/);
  assert.match(homepage, /const inventoryLoadFailed = Boolean\(hotelsError \|\| ratesError\)/);
  assert.match(homepage, /Live listings are temporarily unavailable/);
  assert.match(homepage, /Hotel partners are being onboarded/);
  assert.match(homepage, /inventoryLoadFailed \?/);
});
