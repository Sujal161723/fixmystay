import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("route loading UI appears immediately while server pages resolve", () => {
  const loading = readFileSync(new URL("../app/loading.tsx", import.meta.url), "utf8");
  const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
  assert.match(loading, /role="status"/);
  assert.match(loading, /Opening FIXMYSTAY/);
  assert.match(css, /\.route-loading/);
  assert.match(css, /fixmystay-route-progress/);
});
