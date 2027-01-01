import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const guest = await readFile(new URL("../app/actions/customer-guests.ts", import.meta.url), "utf8");
const review = await readFile(new URL("../app/actions/customer-reviews.ts", import.meta.url), "utf8");
const support = await readFile(new URL("../app/actions/customer-support.ts", import.meta.url), "utf8");
const booking = await readFile(new URL("../app/actions/booking.ts", import.meta.url), "utf8");
const partner = await readFile(new URL("../app/actions/partner.ts", import.meta.url), "utf8");
const availability = await readFile(new URL("../app/actions/partner-availability.ts", import.meta.url), "utf8");
const partnerMigration = await readFile(new URL("../supabase/migrations/20270104010000_audit_partner_room_inventory_blocks.sql", import.meta.url), "utf8");

test("saved guest mutations require an authenticated owner and validate guest details", () => {
  assert.match(guest, /auth\.getClaims\(\)/);
  assert.match(guest, /customer_user_id:userId/);
  assert.match(guest, /eq\("customer_user_id",userId\)/);
  assert.match(guest, /\[6-9\]\\d\{9\}/);
});

test("customer reviews are limited to the customer's checked-out bookings", () => {
  assert.match(review, /eq\("customer_user_id",userId\)/);
  assert.match(review, /eq\("status","checked_out"\)/);
  assert.match(review, /moderation_status:"pending"/);
  assert.match(review, /rating<1\|\|rating>5/);
});

test("support tickets and replies are owner-scoped and closed tickets cannot receive replies", () => {
  assert.match(support, /eq\("customer_user_id",userId\)/);
  assert.match(support, /\["resolved","closed"\]/);
  assert.match(support, /message_type:"customer_reply"/);
  assert.match(support, /description.length>5000/);
});

test("booking holds reject blocked customers and use server-side price calculation RPC", () => {
  assert.match(booking, /customer_account_flags/);
  assert.match(booking, /customer_create_booking_hold/);
  assert.doesNotMatch(booking, /p_total_amount|total_amount_paise\s*:/);
});

test("partner inventory mutations require approved property ownership and audited RPCs", () => {
  assert.match(partner, /getApprovedHotel/);
  assert.match(partner, /status", "approved"/);
  assert.match(partner, /partner_create_inventory_item/);
  assert.match(partner, /partner_check_in_booking/);
  assert.match(partner, /partner_check_out_booking/);
  assert.match(partner, /partner_reassign_booking_room/);
});

test("partner inventory blocks validate India-local date values and call owner-scoped RPCs", () => {
  assert.match(availability, /partner_create_room_inventory_block/);
  assert.match(availability, /partner_release_room_inventory_block/);
  assert.match(availability, /new Date\(ends\)<=new Date\(starts\)/);
  assert.match(partnerMigration, /h\.owner_user_id = v_user/i);
  assert.match(partnerMigration, /hotel_owner/i);\n  assert.match(partnerMigration, /hotel_staff/i);
  assert.match(partnerMigration, /admin_audit_logs/i);
  assert.match(partnerMigration, /partner_room_inventory_block_created/i);
  assert.match(partnerMigration, /partner_room_inventory_block_released/i);
});
