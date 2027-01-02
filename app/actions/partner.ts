"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

function field(formData: FormData, key: string) {
  return String(formData.get(key) ?? "").trim();
}

async function getApprovedHotel() {
  const supabase = await createClient();
  const { data, error: claimsError } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (claimsError || !userId) redirect("/partner/login");

  const [{ data: owned, error: ownedError }, { data: assignments, error: assignmentError }] = await Promise.all([
    supabase.from("hotels")
      .select("id,status").eq("owner_user_id", userId).eq("status", "approved")
      .limit(2),
    supabase.from("user_roles")
      .select("hotel_id").eq("user_id", userId).eq("role", "hotel_owner")
      .limit(2),
  ]);

  if (ownedError || assignmentError) {
    redirect("/partner/dashboard?error=Property%20ownership%20could%20not%20be%20verified");
  }
  if ((owned?.length ?? 0) > 1 || (assignments?.length ?? 0) > 1) {
    redirect("/partner/dashboard?error=Multiple%20property%20assignments%20found.%20Contact%20support");
  }

  const assignedId = assignments?.[0]?.hotel_id;
  let assignedHotelId: string | null = null;
  if (assignedId) {
    const { data: assignedHotel, error: assignedHotelError } = await supabase.from("hotels")
      .select("id,status").eq("id", assignedId).eq("status", "approved").maybeSingle();
    if (assignedHotelError) {
      redirect("/partner/dashboard?error=Assigned%20property%20could%20not%20be%20verified");
    }
    assignedHotelId = assignedHotel?.id ?? null;
  }

  const candidates = [...new Set([
    ...(owned ?? []).map(hotel => hotel.id),
    ...(assignedHotelId ? [assignedHotelId] : []),
  ])];
  if (candidates.length > 1) {
    redirect("/partner/dashboard?error=Multiple%20approved%20properties%20found.%20Contact%20support");
  }
  const hotelId = candidates[0];
  if (!hotelId) {
    redirect("/partner/dashboard?error=Only%20an%20approved%20hotel%20owner%20can%20manage%20inventory");
  }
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
  const { error } = await supabase.rpc("partner_create_inventory_item", {
    p_operation: "create_category", p_hotel_id: hotelId,
    p_payload: { name, description, max_guests: maxGuests },
  });
  if (error) redirect("/partner/dashboard?error=Could%20not%20save%20room%20category");
  redirect("/partner/dashboard?saved=category");
}

export async function createPhysicalRoom(formData: FormData) {
  const categoryId = field(formData, "room_category_id");
  const roomCode = field(formData, "room_code");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(categoryId) || roomCode.length < 1 || roomCode.length > 24) redirect("/partner/dashboard?error=Enter%20a%20valid%20room%20number");
  const { supabase, hotelId } = await getApprovedHotel();
  const { error } = await supabase.rpc("partner_create_inventory_item", {
    p_operation: "create_room", p_hotel_id: hotelId,
    p_payload: { room_category_id: categoryId, room_code: roomCode },
  });
  if (error) redirect("/partner/dashboard?error=Could%20not%20add%20room.%20Check%20category%20and%20duplicate%20room%20number.");
  redirect("/partner/dashboard?saved=room");
}

export async function createRatePlan(formData: FormData) {
  const categoryId = field(formData, "room_category_id");
  const label = field(formData, "label");
  const durationHours = Number(field(formData, "duration_hours"));
  const priceRupees = Number(field(formData, "price_rupees"));
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(categoryId) || label.length < 2 || !Number.isInteger(durationHours) || durationHours < 1 || durationHours > 72 || !Number.isFinite(priceRupees) || priceRupees <= 0 || priceRupees > 1000000) {
    redirect("/partner/dashboard?error=Enter%20valid%20rate%20details");
  }
  const { supabase, hotelId } = await getApprovedHotel();
  const { error } = await supabase.rpc("partner_create_inventory_item", {
    p_operation: "create_rate", p_hotel_id: hotelId,
    p_payload: { room_category_id: categoryId, label, duration_minutes: durationHours * 60, price_paise: Math.round(priceRupees * 100) },
  });
  if (error) redirect("/partner/dashboard?error=Could%20not%20save%20rate%20plan");
  redirect("/partner/dashboard?saved=rate");
}


export async function updateRoomOperationalStatus(formData: FormData) {
  const roomId = field(formData, "room_id");
  const nextStatus = field(formData, "operational_status");
  const allowed = ["cleaning", "inspection", "ready", "maintenance"];
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(roomId) || !allowed.includes(nextStatus)) {
    redirect("/partner/dashboard?error=Invalid%20room%20status%20request");
  }

  const supabase = await createClient();
  const { data: claims, error: authError } = await supabase.auth.getClaims();
  if (authError || !claims?.claims?.sub) redirect("/partner/login");

  const { error } = await supabase.rpc("partner_update_room_operational_status", {
    p_room_id: roomId,
    p_next_status: nextStatus,
  });
  if (error) {
    redirect("/partner/dashboard?error=" + encodeURIComponent(error.message));
  }
  redirect("/partner/dashboard?saved=housekeeping");
}

export async function reassignBookingRoom(formData: FormData) {
  const bookingId = field(formData, "booking_id");
  const targetRoomId = field(formData, "room_id");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(bookingId) || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(targetRoomId)) {
    redirect("/partner/dashboard?error=Select%20a%20booking%20and%20room");
  }

  const supabase = await createClient();
  const { data: claims, error: authError } = await supabase.auth.getClaims();
  if (authError || !claims?.claims?.sub) redirect("/partner/login");

  const { error } = await supabase.rpc("partner_reassign_booking_room", {
    p_booking_id: bookingId,
    p_room_id: targetRoomId,
  });
  if (error) {
    redirect("/partner/dashboard?error=" + encodeURIComponent(error.message));
  }
  redirect("/partner/dashboard?saved=assignment");
}

export async function checkInBooking(formData: FormData) {
  const bookingId = field(formData, "booking_id");
  const identityVerified = field(formData, "identity_verified") === "yes";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(bookingId) || !identityVerified) {
    redirect("/partner/dashboard?error=Confirm%20guest%20identity%20verification%20before%20check-in");
  }
  const supabase = await createClient();
  const { data: claims, error: authError } = await supabase.auth.getClaims();
  if (authError || !claims?.claims?.sub) redirect("/partner/login");
  const { error } = await supabase.rpc("partner_check_in_booking", {
    p_booking_id: bookingId,
    p_identity_verified: true,
  });
  if (error) redirect("/partner/dashboard?error=" + encodeURIComponent(error.message));
  redirect("/partner/dashboard?saved=checkin");
}

export async function checkOutBooking(formData: FormData) {
  const bookingId = field(formData, "booking_id");
  const note = field(formData, "checkout_note");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(bookingId)) redirect("/partner/dashboard?error=Booking%20not%20found");
  const supabase = await createClient();
  const { data: claims, error: authError } = await supabase.auth.getClaims();
  if (authError || !claims?.claims?.sub) redirect("/partner/login");
  const { error } = await supabase.rpc("partner_check_out_booking", {
    p_booking_id: bookingId,
    p_note: note || null,
  });
  if (error) redirect("/partner/dashboard?error=" + encodeURIComponent(error.message));
  redirect("/partner/dashboard?saved=checkout");
}


export async function reviewCancellationRequest(formData: FormData) {
  const requestId = field(formData, "request_id");
  const decision = field(formData, "decision");
  const note = field(formData, "partner_note").slice(0, 500);
  if (!/^[0-9a-f-]{36}$/i.test(requestId) || !["under_review", "rejected"].includes(decision)) {
    redirect("/partner/dashboard?error=Invalid%20cancellation%20review");
  }

  const supabase = await createClient();
  const { data: claims, error: authError } = await supabase.auth.getClaims();
  if (authError || !claims?.claims?.sub) redirect("/partner/login");

  const { error } = await supabase.rpc("partner_review_cancellation_request", {
    p_request_id: requestId,
    p_decision: decision,
    p_partner_note: note || null,
  });
  if (error) redirect("/partner/dashboard?error=" + encodeURIComponent(error.message));
  redirect("/partner/dashboard?saved=cancellation_review");
}
