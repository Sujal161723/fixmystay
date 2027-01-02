import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../app/components/realtime-refresh.tsx", import.meta.url), "utf8");

test("realtime subscriptions are scoped to admin and partner workspaces", () => {
  assert.match(source, /pathname\.startsWith\("\/admin"\)/);
  assert.match(source, /pathname\.startsWith\("\/partner"\)/);
  assert.match(source, /if \(!isAdmin && !isPartner\) return/);
  assert.match(source, /\[portal, router\]/);
});

test("customer browsing is not subscribed to operational tables", () => {
  assert.match(source, /const portal = .*: "public"/);
  assert.match(source, /if \(!isAdmin && !isPartner\) return/);
});
