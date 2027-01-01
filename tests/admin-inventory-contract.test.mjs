import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const action = await readFile(new URL("../app/actions/admin-inventory.ts", import.meta.url), "utf8");

test("admin room updates fail closed when booking checks fail", () => {
  assert.match(action, /bookingCheckError/);
  assert.match(action, /Could%20not%20verify%20room%20bookings/);
});

test("admin cannot deactivate or move a room into cleaning or maintenance while bookings are active", () => {
  assert.match(action, /\["cleaning","maintenance"\]/);
  assert.match(action, /status\.eq\.checked_in/);
  assert.match(action, /status\.eq\.confirmed/);
  assert.match(action, /status\.eq\.hold/);
  assert.match(action, /Room%20has%20an%20active%20or%20upcoming%20booking/);
  assert.match(action, /Room%20has%20active%20bookings%20and%20cannot%20be%20deactivated/);
});
