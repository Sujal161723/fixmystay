import assert from "node:assert/strict";
import test from "node:test";
import { assertStagingTarget } from "./staging-target-guard.mjs";

const required = [
  "SUPABASE_URL",
  "SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "FIXMYSTAY_TEST_CUSTOMER_ACCESS_TOKEN",
  "FIXMYSTAY_TEST_HOTEL_ID",
  "FIXMYSTAY_TEST_ROOM_ID",
  "FIXMYSTAY_TEST_RATE_PLAN_ID",
  "FIXMYSTAY_TEST_CHECK_IN",
  "FIXMYSTAY_TEST_ENVIRONMENT",
  "FIXMYSTAY_STAGING_PROJECT_REF",
  "FIXMYSTAY_PRODUCTION_PROJECT_REF",
];
const missing = required.filter((key) => !process.env[key]);
const enabled = missing.length === 0 && process.env.FIXMYSTAY_BOOKING_CONCURRENCY_CONFIRMED === "true";

test("concurrent booking holds cannot reserve the same room and time twice", {
  skip: !enabled ? `Requires a disposable staging room and customer token. Missing: ${missing.join(", ") || "FIXMYSTAY_BOOKING_CONCURRENCY_CONFIRMED=true"}` : false,
}, async () => {
  assertStagingTarget();
  const base = process.env.SUPABASE_URL.replace(/\/$/, "");
  const token = process.env.FIXMYSTAY_TEST_CUSTOMER_ACCESS_TOKEN;
  const hotelId = process.env.FIXMYSTAY_TEST_HOTEL_ID;
  const roomId = process.env.FIXMYSTAY_TEST_ROOM_ID;
  const checkIn = process.env.FIXMYSTAY_TEST_CHECK_IN;
  assert.match(hotelId, /^[0-9a-f-]{36}$/i);
  assert.match(roomId, /^[0-9a-f-]{36}$/i);
  assert.match(process.env.FIXMYSTAY_TEST_RATE_PLAN_ID, /^[0-9a-f-]{36}$/i);
  assert.ok(Date.parse(checkIn) > Date.now(), "test check-in must be in the future");

  const attempt = async () => {
    const response = await fetch(`${base}/rest/v1/rpc/customer_create_booking_hold`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: process.env.SUPABASE_ANON_KEY,
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        p_hotel_id: hotelId,
        p_room_id: roomId,
        p_rate_plan_id: process.env.FIXMYSTAY_TEST_RATE_PLAN_ID,
        p_check_in: checkIn,
        p_guest_name: "FIXMYSTAY Concurrency Test",
        p_guest_phone: "9999999999",
      }),
      signal: AbortSignal.timeout(20000),
    });
    return { status: response.status, body: await response.json().catch(() => ({})) };
  };

  const results = await Promise.all(Array.from({ length: 8 }, attempt));
  const winners = results.filter((result) => result.status === 200);
  assert.equal(winners.length, 1, `expected exactly one hold, received ${winners.length}; responses: ${JSON.stringify(results)}`);
  for (const result of results) {
    assert.ok(result.status === 200 || result.status === 400 || result.status === 409,
      `unexpected response ${result.status}: ${JSON.stringify(result.body)}`);
  }

  const db = await fetch(
    `${base}/rest/v1/bookings?hotel_id=eq.${hotelId}&room_id=eq.${roomId}&check_in=eq.${encodeURIComponent(checkIn)}&select=id,status,hold_expires_at`,
    {
      headers: {
        apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
      },
      signal: AbortSignal.timeout(15000),
    },
  );
  assert.equal(db.status, 200, "could not verify persisted booking holds");
  const rows = await db.json();
  assert.equal(rows.length, 1, "database must contain exactly one booking for the test room and time");
  assert.equal(rows[0].status, "hold");
});
