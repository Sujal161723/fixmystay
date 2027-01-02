"use server";

import { randomUUID } from "crypto";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

function field(data: FormData, key: string) { return String(data.get(key) ?? "").trim(); }

async function requireSuperAdmin() {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (error || !userId) redirect("/admin/login");
  const { data: roles, error: roleError } = await supabase.from("user_roles")
    .select("role,hotel_id").eq("user_id", userId).eq("role", "super_admin").is("hotel_id", null).limit(1);
  if (roleError || !roles?.length) redirect("/admin/login?error=Super%20Admin%20access%20required");
  return { supabase, userId };
}

export async function createHotelByAdmin(formData: FormData) {
  const name = field(formData, "name");
  const address = field(formData, "address");
  const city = field(formData, "city");
  const pincode = field(formData, "pincode");
  const description = field(formData, "description");
  if (name.length < 3 || address.length < 8 || city.length < 2 || (pincode && !/^[0-9]{6}$/.test(pincode))) {
    redirect("/admin/dashboard?error=Enter%20valid%20hotel%20details");
  }
  const { supabase, userId } = await requireSuperAdmin();
  const slug = `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48)}-${randomUUID().slice(0, 8)}`;
  const { data: hotel, error } = await supabase.from("hotels").insert({
    owner_user_id: userId, name, slug, address, city, state: "Maharashtra",
    pincode: pincode || null, description: description || null,
    status: "draft", management_model: "marketplace",
  }).select("id").single();
  if (error || !hotel) redirect("/admin/dashboard?error=Hotel%20could%20not%20be%20created");
  await supabase.from("admin_audit_logs").insert({
    actor_user_id: userId, action: "hotel_created", entity_type: "hotel",
    entity_id: hotel.id, details: { name, city, status: "draft" },
  });
  redirect("/admin/dashboard?created=1");
}

export async function updateHotelStatusByAdmin(formData: FormData) {
  const hotelId = field(formData, "hotel_id");
  const status = field(formData, "status");
  const reviewNote = field(formData, "review_note").slice(0, 1000);
  if (status === "rejected" && reviewNote.length < 5) redirect("/admin/hotels/" + hotelId + "?error=Add%20a%20clear%20rejection%20reason%20for%20the%20partner");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(hotelId) || !["draft", "pending_review", "approved", "rejected", "suspended"].includes(status)) {
    redirect("/admin/dashboard?error=Invalid%20hotel%20status");
  }
  const { supabase } = await requireSuperAdmin();
  if (status === "approved") {
    const { data: documents, error: documentError } = await supabase.from("hotel_kyc_documents")
      .select("document_type,verification_status,created_at,id")
      .eq("hotel_id", hotelId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false });
    if (documentError) redirect("/admin/hotels/" + hotelId + "?error=KYC%20verification%20could%20not%20be%20checked");
    const latestStatusByType = new Map<string, string>();
    for (const document of documents ?? []) {
      if (!latestStatusByType.has(document.document_type)) latestStatusByType.set(document.document_type, document.verification_status);
    }
    const requiredDocuments = ["business_registration", "owner_identity", "address_proof"];
    const missingOrUnapproved = requiredDocuments.filter(type => latestStatusByType.get(type) !== "approved");
    if (missingOrUnapproved.length) {
      redirect("/admin/hotels/" + hotelId + "?error=" + encodeURIComponent("Approve all required KYC documents before activating: " + missingOrUnapproved.join(", ")));
    }

    const { data: hotel } = await supabase.from("hotels").select("id,name,address,city,description").eq("id",hotelId).maybeSingle();
    if (!hotel || !hotel.name?.trim() || !hotel.address?.trim() || !hotel.city?.trim() || (hotel.description?.trim().length ?? 0) < 10) {
      redirect("/admin/hotels/" + hotelId + "?error=Complete%20the%20property%20profile%20before%20approval");
    }
    const [
      { count: categoryCount, error: categoryError },
      { count: roomCount, error: roomError },
      { count: rateCount, error: rateError },
      { count: photoCount, error: photoError },
    ] = await Promise.all([
      supabase.from("room_categories").select("id", { count: "exact", head: true }).eq("hotel_id", hotelId).eq("active", true),
      supabase.from("rooms").select("id", { count: "exact", head: true }).eq("hotel_id", hotelId).eq("active", true),
      supabase.from("rate_plans").select("id", { count: "exact", head: true }).eq("hotel_id", hotelId).eq("active", true),
      supabase.from("hotel_photos").select("id", { count: "exact", head: true }).eq("hotel_id", hotelId),
    ]);
    if (categoryError || roomError || rateError || photoError) {
      redirect("/admin/hotels/" + hotelId + "?error=Listing%20readiness%20checks%20could%20not%20be%20completed");
    }
    if (!categoryCount || !roomCount || !rateCount || !photoCount) {
      redirect("/admin/hotels/" + hotelId + "?error=Approval%20requires%20an%20active%20room%20category%2C%20active%20room%2C%20active%20rate%20plan%20and%20property%20photo");
    }
    const { data: activeRooms, error: activeRoomsError } = await supabase
      .from("rooms").select("room_category_id").eq("hotel_id", hotelId).eq("active", true);
    if (activeRoomsError || !activeRooms?.some(room => !!room.room_category_id)) {
      redirect("/admin/hotels/" + hotelId + "?error=At%20least%20one%20active%20room%20must%20belong%20to%20a%20room%20category");
    }
  }
  const { error } = await supabase.rpc("admin_update_hotel_status", {
    p_hotel_id: hotelId,
    p_status: status,
    p_review_note: reviewNote || null,
  });
  if (error) redirect("/admin/hotels/" + hotelId + "?error=" + encodeURIComponent(error.message));
  redirect("/admin/dashboard?updated=1");
}

export async function transferHotelOwnerByAdmin(formData: FormData) {
  const hotelId = field(formData, "hotel_id");
  const phone = field(formData, "partner_phone");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(hotelId) || !/^[6-9][0-9]{9}$/.test(phone)) {
    redirect("/admin/hotels/" + hotelId + "?error=Enter%20a%20valid%20partner%20mobile%20number");
  }
  const { supabase } = await requireSuperAdmin();
  const { error } = await supabase.rpc("admin_transfer_hotel_owner", {
    p_hotel_id: hotelId,
    p_partner_phone: phone,
  });
  if (error) redirect("/admin/hotels/" + hotelId + "?error=" + encodeURIComponent(error.message));
  redirect("/admin/hotels/" + hotelId + "?saved=owner");
}

export async function approveCancellationAndIssueRefund(formData: FormData) {
  const requestId = field(formData, "cancellation_request_id");
  if (!/^[0-9a-f-]{36}$/i.test(requestId)) {
    redirect("/admin/dashboard?error=Invalid%20cancellation%20request");
  }
  const { supabase, userId } = await requireSuperAdmin();
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (sessionError || !accessToken || !supabaseUrl || !anonKey) {
    redirect("/admin/dashboard?error=Refund%20service%20is%20not%20configured");
  }
  const response = await fetch(`${supabaseUrl}/functions/v1/razorpay-payments/refund`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      apikey: anonKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ cancellation_request_id: requestId }),
    cache: "no-store",
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok && response.status !== 202) {
    redirect("/admin/dashboard?error=" + encodeURIComponent(result.error ?? "Refund%20could%20not%20be%20initiated"));
  }
  await supabase.from("admin_audit_logs").insert({
    actor_user_id: userId,
    action: "cancellation_refund_initiated",
    entity_type: "booking_cancellation_request",
    entity_id: requestId,
    details: { provider_status: result.refund_status ?? "pending", accepted: !!result.accepted },
  });
  redirect("/admin/dashboard?refund=initiated");
}


export async function reconcileRefundOperation(formData: FormData) {
  const operationId = field(formData, "refund_operation_id");
  if (!/^[0-9a-f-]{36}$/i.test(operationId)) {
    redirect("/admin/dashboard?error=Invalid%20refund%20operation");
  }
  const { supabase, userId } = await requireSuperAdmin();
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (sessionError || !accessToken || !supabaseUrl || !anonKey) {
    redirect("/admin/dashboard?error=Refund%20reconciliation%20is%20not%20configured");
  }
  const response = await fetch(`${supabaseUrl}/functions/v1/razorpay-payments/reconcile-refund`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, apikey: anonKey, "Content-Type": "application/json" },
    body: JSON.stringify({ refund_operation_id: operationId }),
    cache: "no-store",
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok && response.status !== 202) {
    redirect("/admin/dashboard?error=" + encodeURIComponent(result.error ?? "Refund reconciliation failed"));
  }
  await supabase.from("admin_audit_logs").insert({
    actor_user_id: userId,
    action: "refund_provider_reconciled",
    entity_type: "refund_operation",
    entity_id: operationId,
    details: { provider_status: result.provider_status ?? "unknown", local_status: result.local_status ?? "unchanged", reconciled: !!result.reconciled },
  });
  redirect("/admin/dashboard?reconciled=" + encodeURIComponent(result.provider_status ?? "pending"));
}

export async function updateHotelProfileByAdmin(formData: FormData) {
  const hotelId = field(formData, "hotel_id");
  const name = field(formData, "name");
  const address = field(formData, "address");
  const city = field(formData, "city");
  const pincode = field(formData, "pincode");
  const description = field(formData, "description");
  if (!/^[0-9a-f-]{36}$/i.test(hotelId) || name.length < 3 || address.length < 8 || city.length < 2 || (pincode && !/^[0-9]{6}$/.test(pincode))) {
    redirect("/admin/hotels/" + hotelId + "?error=Enter%20valid%20property%20details");
  }
  const { supabase, userId } = await requireSuperAdmin();
  const { error } = await supabase.from("hotels").update({
    name, address, city, pincode: pincode || null, description: description || null,
  }).eq("id", hotelId);
  if (error) redirect("/admin/hotels/" + hotelId + "?error=" + encodeURIComponent(error.message));
  await supabase.from("admin_audit_logs").insert({
    actor_user_id: userId, action: "hotel_profile_updated", entity_type: "hotel",
    entity_id: hotelId, details: { name, city },
  });
  redirect("/admin/hotels/" + hotelId + "?saved=profile");
}
