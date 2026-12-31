"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

async function requireSuperAdmin() {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (!userId) redirect("/admin/login");
  const { data: role } = await supabase.from("user_roles").select("user_id").eq("user_id", userId).eq("role", "super_admin").is("hotel_id", null).maybeSingle();
  if (!role) redirect("/admin/login?error=Super%20Admin%20access%20required");
  return { supabase, userId };
}

export async function saveHotelCommercialTerms(formData: FormData) {
  const hotelId = String(formData.get("hotel_id") ?? "").trim();
  const planType = String(formData.get("plan_type") ?? "").trim();
  const commissionPercent = Number(formData.get("commission_percent"));
  const monthlyRupees = Number(formData.get("monthly_subscription_rupees"));
  const conveniencePercent = Number(formData.get("convenience_fee_percent"));
  if (!/^[0-9a-f-]{36}$/i.test(hotelId) || !["commission", "subscription"].includes(planType) ||
      !Number.isFinite(commissionPercent) || commissionPercent < 0 || commissionPercent > 100 ||
      !Number.isFinite(conveniencePercent) || conveniencePercent < 0 || conveniencePercent > 100 ||
      !Number.isSafeInteger(monthlyRupees) || monthlyRupees < 0 || monthlyRupees > 100000000) {
    redirect("/admin/hotels/" + hotelId + "?error=Check%20commercial%20terms");
  }
  const { supabase, userId } = await requireSuperAdmin();
  const { error } = await supabase.from("hotel_commercial_terms").upsert({
    hotel_id: hotelId,
    plan_type: planType,
    commission_bps: planType === "commission" ? Math.round(commissionPercent * 100) : 0,
    monthly_subscription_paise: planType === "subscription" ? monthlyRupees * 100 : 0,
    convenience_fee_bps: Math.round(conveniencePercent * 100),
    updated_by: userId,
    updated_at: new Date().toISOString(),
  }, { onConflict: "hotel_id" });
  if (error) redirect("/admin/hotels/" + hotelId + "?error=" + encodeURIComponent(error.message));
  revalidatePath("/admin/hotels/" + hotelId);
  revalidatePath("/admin/control-center");
  redirect("/admin/hotels/" + hotelId + "?saved=commercial");
}

export async function createFeaturedSlot(formData: FormData) {
  const hotelId = String(formData.get("hotel_id") ?? "").trim();
  const startsAt = String(formData.get("starts_at") ?? "").trim();
  const expiresAt = String(formData.get("expires_at") ?? "").trim();
  const amountRupees = Number(formData.get("amount_rupees"));
  const localDateTime = (value: string) => /^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}$/.test(value) ? new Date(value + ":00+05:30") : new Date(NaN);
  const start = localDateTime(startsAt);
  const end = localDateTime(expiresAt);
  if (!/^[0-9a-f-]{36}$/i.test(hotelId) || !startsAt || !expiresAt ||
      Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start ||
      !Number.isSafeInteger(amountRupees) || amountRupees < 0 || amountRupees > 100000000) {
    redirect("/admin/hotels/" + hotelId + "?error=Check%20featured%20slot%20dates%20and%20amount");
  }
  const { supabase, userId } = await requireSuperAdmin();
  const { error } = await supabase.from("hotel_featured_slots").insert({
    hotel_id: hotelId,
    starts_at: start.toISOString(),
    expires_at: end.toISOString(),
    amount_paise: amountRupees * 100,
    status: start > new Date() ? "scheduled" : "active",
    created_by: userId,
  });
  if (error) redirect("/admin/hotels/" + hotelId + "?error=" + encodeURIComponent(error.message));
  revalidatePath("/admin/hotels/" + hotelId);
  revalidatePath("/admin/control-center");
  redirect("/admin/hotels/" + hotelId + "?saved=featured");
}

export async function cancelFeaturedSlot(formData: FormData) {
  const hotelId = String(formData.get("hotel_id") ?? "").trim();
  const slotId = String(formData.get("slot_id") ?? "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(hotelId) || !/^[0-9a-f-]{36}$/i.test(slotId)) redirect("/admin/control-center?error=Invalid%20featured%20slot");
  const { supabase } = await requireSuperAdmin();
  const { error } = await supabase.from("hotel_featured_slots").update({ status: "cancelled" }).eq("id", slotId).eq("hotel_id", hotelId).in("status", ["scheduled", "active"]);
  if (error) redirect("/admin/hotels/" + hotelId + "?error=" + encodeURIComponent(error.message));
  revalidatePath("/admin/hotels/" + hotelId);
  redirect("/admin/hotels/" + hotelId + "?saved=featured");
}
