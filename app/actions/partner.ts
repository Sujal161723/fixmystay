"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

function field(formData: FormData, key: string) {
  return String(formData.get(key) ?? "").trim();
}

async function getApprovedHotel() {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (error || !userId) redirect("/partner/login");
  const { data: owned } = await supabase.from("hotels")
    .select("id,status").eq("owner_user_id", userId).eq("status", "approved")
    .order("created_at", { ascending: false }).limit(1);
  let hotelId = owned?.[0]?.id;
  if (!hotelId) {
    const { data: assignments } = await supabase.from("user_roles")
      .select("hotel_id").eq("user_id", userId).eq("role", "hotel_owner").limit(1);
    const assignedId = assignments?.[0]?.hotel_id;
    if (assignedId) {
      const { data: assignedHotel } = await supabase.from("hotels")
        .select("id").eq("id", assignedId).eq("status", "approved").maybeSingle();
      hotelId = assignedHotel?.id;
    }
  }
  if (!hotelId) redirect("/partner/dashboard?error=Only%20an%20approved%20hotel%20owner%20can%20manage%20inventory");
  return { supabase, hotelId };
}

export async function createRoomCategory(formData: FormData) {
  const name = field(formData, "name");
  const maxGuests = Number(field(formData, "max_guests") || 2);
  const description = field(formData, "description");
  if (name.length < 2 || !Number.isInteger(maxGuests) || maxGuests < 1 || maxGuests > 20) {
    redirect("/partner/dashboard?error=Enter%20a%20valid%20room%20category");
  }
  const { supabase, hotelId } = await getApprovedHotel();
  const { error } = await supabase.from("room_categories").insert({
    hotel_id: hotelId, name, description: description || null, max_guests: maxGuests, amenities: [], active: true,
  });
  if (error) redirect("/partner/dashboard?error=Could%20not%20save%20room%20category");
  redirect("/partner/dashboard?saved=category");
}

export async function createPhysicalRoom(formData: FormData) {
  const categoryId = field(formData, "room_category_id");
  const roomCode = field(formData, "room_code");
  if (!categoryId || roomCode.length < 1 || roomCode.length > 24) redirect("/partner/dashboard?error=Enter%20a%20valid%20room%20number");
  const { supabase, hotelId } = await getApprovedHotel();
  const { error } = await supabase.from("rooms").insert({
    hotel_id: hotelId, room_category_id: categoryId, room_code: roomCode, operational_status: "ready", active: true,
  });
  if (error) redirect("/partner/dashboard?error=Could%20not%20add%20room.%20Check%20category%20and%20duplicate%20room%20number.");
  redirect("/partner/dashboard?saved=room");
}

export async function createRatePlan(formData: FormData) {
  const categoryId = field(formData, "room_category_id");
  const label = field(formData, "label");
  const durationHours = Number(field(formData, "duration_hours"));
  const priceRupees = Number(field(formData, "price_rupees"));
  if (!categoryId || label.length < 2 || !Number.isInteger(durationHours) || durationHours < 1 || durationHours > 72 || !Number.isFinite(priceRupees) || priceRupees <= 0 || priceRupees > 1000000) {
    redirect("/partner/dashboard?error=Enter%20valid%20rate%20details");
  }
  const { supabase, hotelId } = await getApprovedHotel();
  const { error } = await supabase.from("rate_plans").insert({
    hotel_id: hotelId, room_category_id: categoryId, label,
    duration_minutes: durationHours * 60, price_paise: Math.round(priceRupees * 100), currency: "INR", active: true,
  });
  if (error) redirect("/partner/dashboard?error=Could%20not%20save%20rate%20plan");
  redirect("/partner/dashboard?saved=rate");
}
