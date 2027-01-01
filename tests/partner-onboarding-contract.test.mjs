import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const action = await readFile(new URL("../app/actions/partner-kyc.ts", import.meta.url), "utf8");
const page = await readFile(new URL("../app/partner/kyc/page.tsx", import.meta.url), "utf8");
const adminAction = await readFile(new URL("../app/actions/admin-kyc.ts", import.meta.url), "utf8");
const adminStatusAction = await readFile(new URL("../app/actions/admin.ts", import.meta.url), "utf8");
const kycReviewMigration = await readFile(new URL("../supabase/migrations/20270103123000_atomic_hotel_kyc_review_and_restrict_direct_updates.sql", import.meta.url), "utf8");
const latestKycGoLiveMigration = await readFile(new URL("../supabase/migrations/20270103133000_require_latest_approved_hotel_kyc_for_go_live.sql", import.meta.url), "utf8");
const atomicHotelStatusMigration = await readFile(new URL("../supabase/migrations/20270103143000_atomic_admin_hotel_status_and_audit.sql", import.meta.url), "utf8");
const privateKycStorageMigration = await readFile(new URL("../supabase/migrations/20270103153000_fix_private_hotel_kyc_storage_path_policies.sql", import.meta.url), "utf8");
const kycOrphanCleanupMigration = await readFile(new URL("../supabase/migrations/20270103163000_allow_cleanup_of_unreferenced_kyc_uploads.sql", import.meta.url), "utf8");


test("private KYC storage policies bind the object folder to the hotel UUID", () => {
  assert.match(privateKycStorageMigration, /storage\.foldername\(objects\.name\)/i);
  assert.match(privateKycStorageMigration, /h\.id::text\s*=\s*\(storage\.foldername\(objects\.name\)\)\[1\]/i);
  assert.match(privateKycStorageMigration, /for select\s+to authenticated/i);
  assert.match(privateKycStorageMigration, /for insert\s+to authenticated/i);
  assert.doesNotMatch(privateKycStorageMigration, /storage\.foldername\(h\.name\)/i);
  assert.match(privateKycStorageMigration, /bucket_id\s*=\s*'hotel-kyc'/i);
});

test("partner KYC cleanup can delete only unreferenced objects in its own hotel folder", () => {
  assert.match(kycOrphanCleanupMigration, /for delete\s+to authenticated/i);
  assert.match(kycOrphanCleanupMigration, /storage\.foldername\(objects\.name\)/i);
  assert.match(kycOrphanCleanupMigration, /not exists\s*\([\s\S]*from public\.hotel_kyc_documents/i);
  assert.match(kycOrphanCleanupMigration, /d\.storage_path = objects\.name/i);
});

test("partner KYC upload and submission fail closed when property ownership is ambiguous", () => {
  assert.match(action, /\.limit\(2\)/);
  assert.match(action, /Multiple%20properties%20found/);
  assert.match(action, /Multiple%20property%20assignments%20found/);
  assert.match(action, /hotelStatus==="approved"/);
  assert.match(page, /\.limit\(2\)/);
  assert.match(page, /Multiple%20properties%20found/);
});

test("property review submission requires latest approved versions of all three mandatory KYC documents", () => {
  assert.match(action, /const required=\["business_registration","owner_identity","address_proof"\]/);
  assert.match(action, /docs\?\.find\(doc=>doc\.document_type===type\)/);
  assert.match(action, /latest\?\.verification_status!=="approved"/);
  assert.match(action, /latest version of every required document must be approved/i);
});

test("partner KYC page explains that upload does not equal approval or publication", () => {
  assert.match(page, /Document approval and property activation are separate checks/);
  assert.match(page, /listing review/);
  assert.match(page, /Submit property for admin review/);
});


test("admin KYC decisions use the atomic audited review RPC", () => {
  assert.match(adminAction, /rpc\("admin_review_hotel_kyc_document"/);
  assert.doesNotMatch(adminAction, /\.from\("hotel_kyc_documents"\)\s*\.update/);
  assert.doesNotMatch(adminAction, /admin_audit_logs/);
});

test("admin approval preflight checks latest KYC versions rather than any older approved upload", () => {
  assert.match(adminStatusAction, /order\("created_at", \{ ascending: false \}\)/);
  assert.match(adminStatusAction, /latestStatusByType\.get\(type\) !== "approved"/);
});

test("admin hotel status changes use an atomic Super Admin RPC with an audit record", () => {
  assert.match(adminStatusAction, /rpc\("admin_update_hotel_status"/);
  assert.doesNotMatch(adminStatusAction, /\.from\("hotels"\)\.update\(update\)/);
  assert.doesNotMatch(adminStatusAction, /action: "hotel_status_changed"/);
  assert.match(atomicHotelStatusMigration, /security definer/i);
  assert.match(atomicHotelStatusMigration, /set search_path\s*=\s*''/i);
  assert.match(atomicHotelStatusMigration, /role::text\s*=\s*'super_admin'/i);
  assert.match(atomicHotelStatusMigration, /for update/i);
  assert.match(atomicHotelStatusMigration, /insert into public\.admin_audit_logs/i);
  assert.match(atomicHotelStatusMigration, /revoke all on function public\.admin_update_hotel_status/i);
  assert.match(atomicHotelStatusMigration, /grant execute[\s\S]*to authenticated/i);
});

test("hotel go-live database guard requires the latest version of every mandatory KYC document to be approved", () => {
  assert.match(latestKycGoLiveMigration, /order by d\.created_at desc, d\.id desc/i);
  assert.match(latestKycGoLiveMigration, /v_doc_status is distinct from 'approved'/i);
  assert.match(latestKycGoLiveMigration, /Latest business registration approval/);
  assert.match(latestKycGoLiveMigration, /Latest owner identity approval/);
  assert.match(latestKycGoLiveMigration, /Latest property address proof approval/);
  assert.match(latestKycGoLiveMigration, /create or replace function public\.guard_hotel_go_live_readiness/i);
});

test("KYC review RPC enforces Super Admin, pending-only decisions and atomic audit logging", () => {
  assert.match(kycReviewMigration, /security definer/i);
  assert.match(kycReviewMigration, /set search_path\s*=\s*''/i);
  assert.match(kycReviewMigration, /role::text\s*=\s*'super_admin'/i);
  assert.match(kycReviewMigration, /verification_status\s*<>\s*'pending'/i);
  assert.match(kycReviewMigration, /insert into public\.admin_audit_logs/i);
  assert.match(kycReviewMigration, /revoke update on table public\.hotel_kyc_documents from anon, authenticated/i);
  assert.match(kycReviewMigration, /grant execute[\s\S]*to authenticated/i);
});
