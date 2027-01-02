import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const customerPage = await readFile(new URL("../app/account/support/page.tsx", import.meta.url), "utf8");
const adminPage = await readFile(new URL("../app/admin/support/page.tsx", import.meta.url), "utf8");
const adminAction = await readFile(new URL("../app/actions/admin-support.ts", import.meta.url), "utf8");
const migration = await readFile(new URL("../supabase/migrations/20270104000000_distinguish_customer_and_staff_support_replies.sql", import.meta.url), "utf8");

test("customer support timeline distinguishes the customer's own replies from staff replies", () => {
  assert.match(customerPage, /message_type.*customer_reply.*staff_reply/);
  assert.match(customerPage, /m\.author_user_id===userId\?"Your reply":"FIXMYSTAY support"/);
  assert.match(migration, /message_type in \('customer_reply', 'staff_reply'\)/);
  assert.doesNotMatch(migration, /message_type in \([^)]*internal_note/);
});

test("admin support replies are explicitly staff replies and internal notes remain private", () => {
  assert.match(adminAction, /\["internal_note","staff_reply"\]/);
  assert.match(adminPage, /value="staff_reply"/);
  assert.match(adminPage, /Internal note/);
  assert.match(migration, /'internal_note'::text, 'customer_reply'::text, 'staff_reply'::text/);
});

const staffGuardMigration = await readFile(new URL("../supabase/migrations/20270104180000_restrict_support_agent_ticket_updates.sql", import.meta.url), "utf8");

test("support agents cannot alter ticket identity or customer-submitted content", () => {
  assert.match(staffGuardMigration, /guard_support_ticket_staff_updates/);
  assert.match(staffGuardMigration, /new\.customer_user_id is distinct from old\.customer_user_id/);
  assert.match(staffGuardMigration, /new\.hotel_id is distinct from old\.hotel_id/);
  assert.match(staffGuardMigration, /new\.booking_id is distinct from old\.booking_id/);
  assert.match(staffGuardMigration, /new\.description is distinct from old\.description/);
  assert.match(staffGuardMigration, /new\.subject is distinct from old\.subject/);
  assert.match(staffGuardMigration, /new\.created_by is distinct from old\.created_by/);
});

test("ticket creation records the authenticated actor and super-admin workflow remains available", () => {
  assert.match(staffGuardMigration, /add column if not exists created_by uuid references auth\.users/);
  assert.match(staffGuardMigration, /new\.created_by := \(select auth\.uid\(\)\)/);
  assert.match(staffGuardMigration, /not v_is_super_admin/);
  assert.match(staffGuardMigration, /before insert or update on public\.support_tickets/);
});

const verifiedCreationMigration = await readFile(new URL("../supabase/migrations/20270104190000_require_verified_support_ticket_creation.sql", import.meta.url), "utf8");

test("support agents cannot directly create tickets for arbitrary customer identities", () => {
  assert.match(verifiedCreationMigration, /drop policy if exists "support agents create tickets"/);
  assert.match(verifiedCreationMigration, /dedicated[\s\S]*audited RPC/i);
  assert.match(verifiedCreationMigration, /Customer self-service and Super Admin ticket creation remain available/);
});

const customerWorkflowGuardMigration = await readFile(new URL("../supabase/migrations/20270104200000_guard_customer_ticket_workflow_fields.sql", import.meta.url), "utf8");

test("customer-created tickets cannot set staff-only workflow fields", () => {
  assert.match(customerWorkflowGuardMigration, /new\.status is distinct from 'open'/);
  assert.match(customerWorkflowGuardMigration, /new\.priority is distinct from 'normal'/);
  assert.match(customerWorkflowGuardMigration, /new\.assigned_to is not null/);
  assert.match(customerWorkflowGuardMigration, /new\.resolution_note is not null/);
  assert.match(customerWorkflowGuardMigration, /new\.resolved_at is not null/);
});

test("ticket assignment must target a global support agent", () => {
  assert.match(customerWorkflowGuardMigration, /ur\.role::text = 'support_agent'/);
  assert.match(customerWorkflowGuardMigration, /ur\.hotel_id is null/);
  assert.match(customerWorkflowGuardMigration, /Assigned user must be a global support agent/);
});

const atomicSupportAuditMigration = await readFile(new URL("../supabase/migrations/20270104210000_atomic_support_ticket_audit_actions.sql", import.meta.url), "utf8");
const adminSupportAction = await readFile(new URL("../app/actions/admin-support.ts", import.meta.url), "utf8");

test("support ticket updates and audit entries commit in one database transaction", () => {
  assert.match(atomicSupportAuditMigration, /admin_update_support_ticket_with_audit/);
  assert.match(atomicSupportAuditMigration, /update public\.support_tickets/);
  assert.match(atomicSupportAuditMigration, /insert into public\.admin_audit_logs/);
  assert.match(atomicSupportAuditMigration, /for update/);
  assert.match(adminSupportAction, /rpc\("admin_update_support_ticket_with_audit"/);
  assert.doesNotMatch(adminSupportAction, /from\("admin_audit_logs"\)/);
});

test("staff support messages and audit entries commit atomically", () => {
  assert.match(atomicSupportAuditMigration, /admin_add_support_ticket_message_with_audit/);
  assert.match(atomicSupportAuditMigration, /insert into public\.support_ticket_messages/);
  assert.match(atomicSupportAuditMigration, /insert into public\.admin_audit_logs/);
  assert.match(adminSupportAction, /rpc\("admin_add_support_ticket_message_with_audit"/);
});

test("atomic support RPCs validate staff roles and restrict execution to authenticated users", () => {
  assert.match(atomicSupportAuditMigration, /security definer/);
  assert.match(atomicSupportAuditMigration, /select auth\.uid\(\)/);
  assert.match(atomicSupportAuditMigration, /ur\.role::text in \('super_admin','support_agent'\)/);
  assert.match(atomicSupportAuditMigration, /revoke all on function public\.admin_update_support_ticket_with_audit/);
  assert.match(atomicSupportAuditMigration, /grant execute on function public\.admin_update_support_ticket_with_audit[^;]+to authenticated/);
  assert.match(atomicSupportAuditMigration, /p_status is null or p_priority is null/);
});

test("atomic support audit RPCs are owned by postgres", () => {
  assert.match(atomicSupportAuditMigration, /alter function public\.admin_update_support_ticket_with_audit\(uuid,text,text,uuid\) owner to postgres/i);
  assert.match(atomicSupportAuditMigration, /alter function public\.admin_add_support_ticket_message_with_audit\(uuid,text,text\) owner to postgres/i);
});

test("staff cannot bypass transactional audit RPCs with direct table writes", () => {
  assert.match(atomicSupportAuditMigration, /drop policy if exists "support agents update tickets"/);
  assert.match(atomicSupportAuditMigration, /drop policy if exists "super admins manage tickets"/);
  assert.match(atomicSupportAuditMigration, /create policy "super admins read all support tickets"/);
  assert.match(atomicSupportAuditMigration, /drop policy if exists "support staff add ticket messages"/);
});
