import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";

const migrationDir = new URL("../supabase/migrations/", import.meta.url);
const names = (await readdir(migrationDir)).filter((name) => name.endsWith(".sql")).sort();
const versionOf = (name) => name.match(/^(\d+)_/)?.[1] ?? null;
const versionGroups = new Map();
for (const name of names) {
  const version = versionOf(name);
  assert.ok(version, `Migration has no numeric version prefix: ${name}`);
  versionGroups.set(version, [...(versionGroups.get(version) ?? []), name]);
}

test("every Supabase migration has a unique numeric version", () => {
  const duplicates = [...versionGroups.entries()].filter(([, files]) => files.length > 1);
  assert.deepEqual(duplicates, [], `Duplicate migration versions: ${JSON.stringify(duplicates)}`);
});

test("partner onboarding notification migration runs after notification preferences", () => {
  const prefs = names.indexOf("20270101170001_user_notification_preferences.sql");
  const onboarding = names.indexOf("20270101170002_partner_onboarding_automation_and_status_notifications.sql");
  assert.ok(prefs >= 0 && onboarding > prefs, "notification preferences must exist before onboarding status trigger is installed");
});

test("partner tax reminder extension runs after email outbox and category gate", () => {
  const outbox = names.indexOf("20270101190000_notification_email_outbox.sql");
  const categoryGate = names.indexOf("20270101200000_gate_email_queue_by_notification_category.sql");
  const reminders = names.indexOf("20270101200002_add_partner_tax_compliance_reminders.sql");
  assert.ok(outbox >= 0 && categoryGate > outbox && reminders > categoryGate,
    "tax reminder migration must run after the email outbox and category gate");
});

test("trigger privilege hardening runs after all trigger functions it revokes", () => {
  const roomBlocks = names.indexOf("20270101170000_room_level_availability_and_maintenance_blocks.sql");
  const onboarding = names.indexOf("20270101170002_partner_onboarding_automation_and_status_notifications.sql");
  const revoke = names.indexOf("20270101210001_revoke_public_execute_from_trigger_functions.sql");
  assert.ok(roomBlocks >= 0 && onboarding > roomBlocks && revoke > onboarding,
    "trigger privilege revocations must run after their trigger functions are created");
});

test("tax reminder migration preserves the dedicated partner-compliance email preference", async () => {
  const path = new URL("20270101200002_add_partner_tax_compliance_reminders.sql", migrationDir);
  const source = await readFile(path, "utf8");
  assert.match(source, /new\.notification_type='partner_tax_compliance'[\s\S]*?p\.partner_compliance_updates_enabled/i);
  assert.match(source, /notification_email_outbox/);
});

test("contract tests reference migration filenames that exist in the repository", async () => {
  const testDir = new URL("../tests/", import.meta.url);
  const testFiles = (await readdir(testDir)).filter((name) => name.endsWith(".mjs"));
  for (const testFile of testFiles) {
    const source = await readFile(new URL(testFile, testDir), "utf8");
    for (const match of source.matchAll(/supabase\\/migrations\\/([A-Za-z0-9_.-]+\\.sql)/g)) {
      assert.ok(names.includes(match[1]), `${testFile} references missing migration ${match[1]}`);
    }
  }
});
