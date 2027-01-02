import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const action = await readFile(new URL("../app/actions/partner-kyc.ts", import.meta.url), "utf8");
const page = await readFile(new URL("../app/partner/kyc/page.tsx", import.meta.url), "utf8");
const adminAction = await readFile(new URL("../app/actions/admin-kyc.ts", import.meta.url), "utf8");
const bookingAction = await readFile(new URL("../app/actions/booking.ts", import.meta.url), "utf8");
const adminStatusAction = await readFile(new URL("../app/actions/admin.ts", import.meta.url), "utf8");
const kycReviewMigration = await readFile(new URL("../supabase/migrations/20270103123000_atomic_hotel_kyc_review_and_restrict_direct_updates.sql", import.meta.url), "utf8");
const latestKycGoLiveMigration = await readFile(new URL("../supabase/migrations/20270103133000_require_latest_approved_hotel_kyc_for_go_live.sql", import.meta.url), "utf8");
const atomicHotelStatusMigration = await readFile(new URL("../supabase/migrations/20270103143000_atomic_admin_hotel_status_and_audit.sql", import.meta.url), "utf8");
const privateKycStorageMigration = await readFile(new URL("../supabase/migrations/20270103153000_fix_private_hotel_kyc_storage_path_policies.sql", import.meta.url), "utf8");
const kycOrphanCleanupMigration = await readFile(new URL("../supabase/migrations/20270103163000_allow_cleanup_of_unreferenced_kyc_uploads.sql", import.meta.url), "utf8");
const partnerReviewSubmissionMigration = await readFile(new URL("../supabase/migrations/20270103173000_secure_partner_property_review_submission.sql", import.meta.url), "utf8");
const partnerProfileUpdateMigration = await readFile(new URL("../supabase/migrations/20270103183000_secure_partner_approved_hotel_profile_updates.sql", import.meta.url), "utf8");
const partnerPropertyAction = await readFile(new URL("../app/actions/partner-property.ts", import.meta.url), "utf8");
const latestAdminKycMigration = await readFile(new URL("../supabase/migrations/20270103193000_latest_kyc_admin_pipeline_and_review.sql", import.meta.url), "utf8");
const adminKycPage = await readFile(new URL("../app/admin/kyc/page.tsx", import.meta.url), "utf8");
const partnerInventoryAction = await readFile(new URL("../app/actions/partner.ts", import.meta.url), "utf8");
const hotelScopedCategoryMigration = await readFile(new URL("../supabase/migrations/20270103203000_enforce_hotel_scoped_room_category_links.sql", import.meta.url), "utf8");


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

test("partner property review uses an owner-checked atomic RPC with latest KYC validation", () => {
  assert.match(action, /rpc\("partner_submit_property_for_review"/);
  assert.doesNotMatch(action, /\.from\("hotels"\)\.update\(\{status:"pending_review"\}\)/);
  assert.match(partnerReviewSubmissionMigration, /security definer/i);
  assert.match(partnerReviewSubmissionMigration, /set search_path\s*=\s*''/i);
  assert.match(partnerReviewSubmissionMigration, /h\.owner_user_id\s*=\s*v_user/i);
  assert.match(partnerReviewSubmissionMigration, /ur\.role\s*=\s*'hotel_owner'/i);
  assert.match(partnerReviewSubmissionMigration, /order by d\.created_at desc, d\.id desc/i);
  assert.match(partnerReviewSubmissionMigration, /v_latest_status is distinct from 'approved'/i);
  assert.match(partnerReviewSubmissionMigration, /partner_onboarding_status_events/i);
  assert.match(partnerReviewSubmissionMigration, /revoke all on function public\.partner_submit_property_for_review/i);
  assert.match(partnerReviewSubmissionMigration, /grant execute[\s\S]*to authenticated/i);
});

test("new partner applications stay in draft until onboarding is complete", () => {
  assert.match(partnerReviewSubmissionMigration, /'draft'\s*,\s*'marketplace'/i);
  assert.match(partnerReviewSubmissionMigration, /partner_submit_hotel_application/i);
});

test("partner KYC page explains that upload does not equal approval or publication", () => {
  assert.match(page, /Document approval and property activation are separate checks/);
  assert.match(page, /listing review/);
  assert.match(page, /Submit property for admin review/);
});


test("approved partner property profile updates use an audited owner-scoped RPC", () => {
  assert.match(partnerPropertyAction, /rpc\("partner_update_approved_hotel_profile"/);
  assert.doesNotMatch(partnerPropertyAction, /\.from\("hotels"\)\.update/);
  assert.match(partnerProfileUpdateMigration, /security definer/i);
  assert.match(partnerProfileUpdateMigration, /set search_path\s*=\s*''/i);
  assert.match(partnerProfileUpdateMigration, /h\.owner_user_id\s*=\s*v_user/i);
  assert.match(partnerProfileUpdateMigration, /h\.status\s*=\s*'approved'/i);
  assert.match(partnerProfileUpdateMigration, /insert into public\.admin_audit_logs/i);
  assert.match(partnerProfileUpdateMigration, /revoke all on function public\.partner_update_approved_hotel_profile/i);
  assert.match(partnerProfileUpdateMigration, /grant execute[\s\S]*to authenticated/i);
});

test("admin pipeline and review actions evaluate only the latest KYC upload", () => {
  assert.match(latestAdminKycMigration, /distinct on\s*\(d\.hotel_id,d\.document_type\)/i);
  assert.match(latestAdminKycMigration, /order by d\.hotel_id,d\.document_type,d\.created_at desc,d\.id desc/i);
  assert.match(latestAdminKycMigration, /newer\.created_at,newer\.id\)\s*>\s*\(v_document\.created_at,v_document\.id\)/i);
  assert.match(latestAdminKycMigration, /superseded\. Review the latest upload instead/i);
  assert.match(latestAdminKycMigration, /for update/i);
});

test("partner inventory fails closed on ambiguous ownership and database enforces same-hotel categories", () => {
  assert.match(partnerInventoryAction, /\.limit\(2\)/);
  assert.match(partnerInventoryAction, /if \(ownedError \|\| assignmentError\)/);
  assert.match(partnerInventoryAction, /Multiple%20approved%20properties%20found/);
  assert.match(hotelScopedCategoryMigration, /foreign key\s*\(hotel_id, room_category_id\)/i);
  assert.match(hotelScopedCategoryMigration, /references public\.room_categories\s*\(hotel_id, id\)/i);
  assert.match(hotelScopedCategoryMigration, /rate_plans_hotel_category_fkey/i);
  assert.match(hotelScopedCategoryMigration, /rooms_hotel_category_fkey/i);
});

test("admin KYC queue marks superseded uploads and hides their review actions", () => {
  assert.match(adminKycPage, /\.order\("id", \{ ascending: false \}\)/);
  assert.match(adminKycPage, /const latestKeys = new Set<string>\(\)/);
  assert.match(adminKycPage, /row\.is_latest && row\.verification_status === "pending"/);
  assert.match(adminKycPage, /This upload has been replaced/);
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

const partnerAvailabilityAction = await readFile(new URL("../app/actions/partner-availability.ts", import.meta.url), "utf8");
const roomInventoryBlockMigration = await readFile(new URL("../supabase/migrations/20270103213000_secure_partner_room_inventory_block_mutations.sql", import.meta.url), "utf8");

test("partner room inventory block RPCs require approved property access and validate reason length", () => {
  assert.match(partnerAvailabilityAction, /rpc\("partner_create_room_inventory_block"/);
  assert.match(partnerAvailabilityAction, /rpc\("partner_release_room_inventory_block"/);
  assert.match(roomInventoryBlockMigration, /h\.status\s*=\s*'approved'/i);
  assert.match(roomInventoryBlockMigration, /length\(btrim\(coalesce\(p_reason,''\)\)\)\s+not between 3 and 300/i);
  assert.match(roomInventoryBlockMigration, /room_inventory_blocks/);
  assert.match(roomInventoryBlockMigration, /set search_path\s*=\s*''/i);
  assert.match(roomInventoryBlockMigration, /revoke all on function public\.partner_create_room_inventory_block/i);
  assert.match(roomInventoryBlockMigration, /grant execute[\s\S]*to authenticated/i);
});

const atomicPartnerInventoryMigration = await readFile(new URL("../supabase/migrations/20270101241000_atomic_partner_inventory_and_block_audit.sql", import.meta.url), "utf8");

test("partner category, room and rate creation use owner-scoped atomic audit RPC", () => {
  assert.equal((partnerInventoryAction.match(/rpc\("partner_create_inventory_item"/g) ?? []).length, 3);
  assert.doesNotMatch(partnerInventoryAction, /\.from\("(room_categories|rooms|rate_plans)"\)\.insert/);
  assert.match(atomicPartnerInventoryMigration, /h\.status='approved'/i);
  assert.match(atomicPartnerInventoryMigration, /ur\.role='hotel_owner'/i);
  assert.match(atomicPartnerInventoryMigration, /insert into public\.admin_audit_logs/i);
  assert.match(atomicPartnerInventoryMigration, /revoke all on function public\.partner_create_inventory_item/i);
  assert.match(atomicPartnerInventoryMigration, /grant execute[\s\S]*to authenticated/i);
});

test("partner inventory block creation and release are atomically audited", () => {
  assert.match(atomicPartnerInventoryMigration, /partner_room_inventory_block_created/);
  assert.match(atomicPartnerInventoryMigration, /partner_room_inventory_block_released/);
  assert.match(atomicPartnerInventoryMigration, /returning b\.hotel_id,b\.room_id into v_hotel_id,v_room_id/i);
  assert.match(atomicPartnerInventoryMigration, /length\(btrim\(coalesce\(p_reason,''\)\)\) not between 3 and 300/i);
});

const restrictPartnerDirectWritesMigration = await readFile(new URL("../supabase/migrations/20270101242000_restrict_partner_direct_inventory_writes.sql", import.meta.url), "utf8");
const revokeDirectInventoryDmlMigration = await readFile(new URL("../supabase/migrations/20270101243000_revoke_direct_inventory_dml.sql", import.meta.url), "utf8");

test("partner inventory table policies cannot bypass audited inventory RPCs", () => {
  assert.match(restrictPartnerDirectWritesMigration, /drop policy if exists "Partner owners manage room categories"/i);
  assert.match(restrictPartnerDirectWritesMigration, /drop policy if exists "Partner owners manage physical rooms"/i);
  assert.match(restrictPartnerDirectWritesMigration, /drop policy if exists "Partner owners manage rate plans"/i);
  assert.match(revokeDirectInventoryDmlMigration, /revoke insert, update, delete, truncate/i);
  assert.match(revokeDirectInventoryDmlMigration, /from anon, authenticated/i);
});

const partnerCategoryAmenitiesMigration = await readFile(new URL("../supabase/migrations/20270101244000_atomic_partner_category_amenities_update.sql", import.meta.url), "utf8");

test("partner category amenities update uses an owner-scoped audited RPC", () => {
  assert.match(partnerPropertyAction, /rpc\("partner_update_room_category_amenities"/);
  assert.doesNotMatch(partnerPropertyAction, /from\("room_categories"\)\.update/);
  assert.match(partnerCategoryAmenitiesMigration, /h\.status='approved'/i);
  assert.match(partnerCategoryAmenitiesMigration, /h\.owner_user_id=v_user/);
  assert.match(partnerCategoryAmenitiesMigration, /insert into public\.admin_audit_logs/i);
  assert.match(partnerCategoryAmenitiesMigration, /revoke all on function public\.partner_update_room_category_amenities/i);
});


test("partner and admin KYC queues cap signed-link generation to recent uploads", () => {
  assert.match(page, /\.limit\(100\)/);
  assert.match(adminKycPage, /\.limit\(100\)/);
  assert.match(adminKycPage, /up to 100 recent uploads/i);
});


test("KYC uploads validate file signatures instead of trusting browser MIME alone", () => {
  assert.match(action, /file\.slice\(0,12\)\.arrayBuffer\(\)/);
  assert.match(action, /file\.type==="application\/pdf"&&starts\(\[0x25,0x50,0x44,0x46,0x2d\]\)/);
  assert.match(action, /file\.type==="image\/jpeg"&&starts\(\[0xff,0xd8,0xff\]\)/);
  assert.match(action, /file\.type==="image\/png"&&starts\(\[0x89,0x50,0x4e,0x47/);
  assert.match(action, /file\.type==="image\/webp"&&starts\(\[0x52,0x49,0x46,0x46\]\)/);
  assert.match(action, /File%20content%20does%20not%20match/);
});


test("KYC queues generate short-lived signed links only for latest document versions", () => {
  assert.match(adminKycPage, /if \(!row\.is_latest\) return \{ \.\.\.row, signed_url: null \}/);
  assert.match(page, /if\(!latestDocIds\.has\(d\.id\)\)return \{\.\.\.d,url:null\}/);
  assert.match(adminKycPage, /createSignedUrl\(row\.storage_path, 300\)/);
  assert.match(page, /createSignedUrl\(d\.storage_path,300\)/);
});


test("admin KYC review validates canonical document UUIDs and bounds reviewer notes", () => {
  assert.match(adminAction, /const isUuid = \/\^\[0-9a-f\]\{8\}-\[0-9a-f\]\{4\}-\[1-8\]\[0-9a-f\]\{3\}-\[89ab\]\[0-9a-f\]\{3\}-\[0-9a-f\]\{12\}\$\/i\.test\(id\)/);
  assert.match(adminAction, /\.trim\(\)\.slice\(0, 500\)/);
  assert.match(adminAction, /status === "rejected" && note.length < 5/);
  assert.match(adminAction, /rpc\("admin_review_hotel_kyc_document"/);
});


test("admin payout-bank review rejects non-canonical UUIDs and caps reviewer notes", () => {
  assert.match(adminAction, /const isUuid = \/\^\[0-9a-f\]\{8\}-\[0-9a-f\]\{4\}-\[1-8\]\[0-9a-f\]\{3\}-\[89ab\]\[0-9a-f\]\{3\}-\[0-9a-f\]\{12\}\$\/i\.test\(id\)/);
  assert.match(adminAction, /const note = String\(formData\.get\("review_note"\) \?\? ""\)\.trim\(\)\.slice\(0,500\)/);
  assert.match(adminAction, /rpc\("admin_review_payout_bank_profile"/);
});


test("admin hotel status and owner transfer require canonical hotel UUIDs", () => {
  assert.match(adminStatusAction, /!\/\^\[0-9a-f\]\{8\}-\[0-9a-f\]\{4\}-\[1-8\]\[0-9a-f\]\{3\}-\[89ab\]\[0-9a-f\]\{3\}-\[0-9a-f\]\{12\}\$\/i\.test\(hotelId\)/);
  assert.match(adminStatusAction, /admin_transfer_hotel_owner/);
});

test("customer booking hold validates hotel, room and rate plan UUIDs before RPC", () => {
  assert.match(bookingAction, /test\(hotelId\)/);
  assert.match(bookingAction, /test\(roomId\)/);
  assert.match(bookingAction, /test\(ratePlanId\)/);
  assert.match(bookingAction, /customer_create_booking_hold/);
});

test("partner room inventory blocks validate canonical hotel, room and block UUIDs", () => {
  assert.equal((partnerAvailabilityAction.match(/\[1-8\]\[0-9a-f\]\{3\}/g) ?? []).length >= 3, true);
  assert.match(partnerAvailabilityAction, /partner_create_room_inventory_block/);
  assert.match(partnerAvailabilityAction, /partner_release_room_inventory_block/);
});

test("partner inventory mutations validate room category, room and booking identifiers", () => {
  assert.match(partnerInventoryAction, /test\(categoryId\)/);
  assert.match(partnerInventoryAction, /test\(roomId\)/);
  assert.match(partnerInventoryAction, /test\(bookingId\)/);
  assert.match(partnerInventoryAction, /partner_reassign_booking_room/);
});

test("partner property category selection validates UUID before database lookup or RPC", () => {
  assert.match(partnerPropertyAction, /test\(categoryId\)/);
  assert.match(partnerPropertyAction, /partner_update_room_category_amenities/);
});
