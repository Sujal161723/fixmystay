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


export async function updateRoomOperationalStatus(formData: FormData) {
  const roomId = field(formData, "room_id");
  const nextStatus = field(formData, "operational_status");
  const allowed = ["cleaning", "inspection", "ready", "maintenance"];
  if (!roomId || !allowed.includes(nextStatus)) {
    redirect("/partner/dashboard?error=Invalid%20room%20status%20request");
  }

  const supabase = await createClient();
  const { data: claims, error: authError } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (authError || !userId) redirect("/partner/login");

  const { data: room } = await supabase.from("rooms")
    .select("id,hotel_id,operational_status").eq("id", roomId).maybeSingle();
  if (!room) redirect("/partner/dashboard?error=Room%20not%20found%20or%20access%20denied");

  const { data: hotel } = await supabase.from("hotels")
    .select("id,status,owner_user_id").eq("id", room.hotel_id).maybeSingle();
  const { data: roles } = await supabase.from("user_roles")
    .select("role").eq("user_id", userId).eq("hotel_id", room.hotel_id);
  const authorized = hotel && (
    hotel.owner_user_id === userId ||
    (roles ?? []).some((r) => ["hotel_owner", "hotel_staff"].includes(r.role))
  );
  if (!hotel || !authorized || hotel.status !== "approved") {
    redirect("/partner/dashboard?error=You%20are%20not%20authorized%20to%20manage%20this%20room");
  }

  const transitions: Record<string, string[]> = {
    ready: ["cleaning", "maintenance"],
    available: ["cleaning", "maintenance"],
    cleaning: ["inspection"],
    inspection: ["ready", "cleaning"],
    maintenance: ["inspection"],
  };
  if (!(transitions[room.operational_status] ?? []).includes(nextStatus)) {
    redirect("/partner/dashboard?error=Invalid%20housekeeping%20step.%20Follow%20the%20room%20workflow");
  }

  // A room with a confirmed upcoming reservation must not be marked for
  // maintenance: doing so would leave a paid/confirmed guest without a
  // usable room even though the booking's inventory lock remains active.
  if (nextStatus === "maintenance") {
    const now = new Date().toISOString();
    const [{ data: checkedInBookings, error: checkedInError }, { data: upcomingBookings, error: upcomingError }] = await Promise.all([
      supabase.from("bookings").select("id").eq("room_id", roomId).eq("status", "checked_in").limit(1),
      supabase.from("bookings").select("id,status,hold_expires_at")
        .eq("room_id", roomId).in("status", ["hold", "confirmed"]).gt("check_out", now),
    ]);

    if (checkedInError || upcomingError) {
      redirect("/partner/dashboard?error=Could%20not%20verify%20room%20reservations.%20Please%20try%20again");
    }
    const blockingBooking = Boolean(checkedInBookings?.length) || (upcomingBookings ?? []).some((booking) =>
      booking.status === "confirmed" ||
      (booking.hold_expires_at && new Date(booking.hold_expires_at).getTime() > Date.now())
    );
    if (blockingBooking) {
      redirect("/partner/dashboard?error=This%20room%20has%20an%20active%20or%20upcoming%20reservation.%20Reassign%20the%20booking%20before%20maintenance");
    }
  }

  const { error } = await supabase.from("rooms")
    .update({ operational_status: nextStatus }).eq("id", roomId);
  if (error) redirect("/partner/dashboard?error=Could%20not%20update%20room%20status");
  redirect("/partner/dashboard?saved=housekeeping");
}


export async function reassignBookingRoom(formData: FormData) {
  const bookingId = field(formData, "booking_id");
  const targetRoomId = field(formData, "room_id");
  if (!bookingId || !targetRoomId) redirect("/partner/dashboard?error=Select%20a%20booking%20and%20room");

  const supabase = await createClient();
  const { data: claims, error: authError } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (authError || !userId) redirect("/partner/login");

  const { data: booking } = await supabase.from("bookings")
    .select("id,hotel_id,room_id,status,rate_plan_id").eq("id", bookingId).maybeSingle();
  if (!booking || !["hold", "confirmed"].includes(booking.status)) {
    redirect("/partner/dashboard?error=Only%20pending%20or%20confirmed%20bookings%20can%20be%20reassigned");
  }

  const { data: hotel } = await supabase.from("hotels")
    .select("id,owner_user_id,status").eq("id", booking.hotel_id).maybeSingle();
  const { data: roles } = await supabase.from("user_roles")
    .select("role").eq("user_id", userId).eq("hotel_id", booking.hotel_id);
  const authorized = hotel && (
    hotel.owner_user_id === userId ||
    (roles ?? []).some((r) => ["hotel_owner", "hotel_staff"].includes(r.role))
  );
  if (!hotel || !authorized || hotel.status !== "approved") {
    redirect("/partner/dashboard?error=You%20are%20not%20authorized%20to%20reassign%20this%20booking");
  }

  const [{ data: currentRoom }, { data: targetRoom }] = await Promise.all([
    supabase.from("rooms").select("room_category_id").eq("id", booking.room_id).eq("hotel_id", booking.hotel_id).maybeSingle(),
    supabase.from("rooms").select("id,room_category_id,operational_status,active").eq("id", targetRoomId).eq("hotel_id", booking.hotel_id).maybeSingle(),
  ]);
  if (!currentRoom || !targetRoom || !targetRoom.active || !["ready", "available"].includes(targetRoom.operational_status)) {
    redirect("/partner/dashboard?error=Choose%20an%20active%20ready%20room%20in%20this%20hotel");
  }

  let requiredCategoryId = currentRoom.room_category_id;
  if (booking.rate_plan_id) {
    const { data: rate } = await supabase.from("rate_plans")
      .select("room_category_id").eq("id", booking.rate_plan_id).eq("hotel_id", booking.hotel_id).maybeSingle();
    if (rate?.room_category_id) requiredCategoryId = rate.room_category_id;
  }
  if (targetRoom.room_category_id !== requiredCategoryId) {
    redirect("/partner/dashboard?error=Room%20must%20match%20the%20booked%20room%20category");
  }

  const { error } = await supabase.from("bookings")
    .update({ room_id: targetRoomId }).eq("id", bookingId);
  if (error) redirect("/partner/dashboard?error=Room%20is%20not%20available%20for%20that%20time%20or%20assignment%20failed");
  redirect("/partner/dashboard?saved=assignment");
}


export async function checkInBooking(formData: FormData) {
  const bookingId = field(formData, "booking_id");
  const identityVerified = field(formData, "identity_verified") === "yes";
  if (!bookingId || !identityVerified) {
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
  if (!bookingId) redirect("/partner/dashboard?error=Booking%20not%20found");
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
  const userId = claims?.claims?.sub;
  if (authError || !userId) redirect("/partner/login");
  const { data: request } = await supabase.from("booking_cancellation_requests")
    .select("id,status,hotel_id").eq("id", requestId).maybeSingle();
  if (!request || !["requested", "under_review"].includes(request.status)) {
    redirect("/partner/dashboard?error=Cancellation%20request%20is%20no%20longer%20open");
  }
  const { data: hotel } = await supabase.from("hotels")
    .select("id,owner_user_id,status").eq("id", request.hotel_id).maybeSingle();
  const { data: roles } = await supabase.from("user_roles")
    .select("role").eq("user_id", userId).eq("hotel_id", request.hotel_id);
  const authorized = hotel && hotel.status === "approved" && (
    hotel.owner_user_id === userId ||
    (roles ?? []).some((r) => ["hotel_owner", "hotel_staff"].includes(r.role))
  );
  if (!authorized) redirect("/partner/dashboard?error=Not%20authorized%20to%20review%20this%20request");
  const { error } = await supabase.from("booking_cancellation_requests").update({
    status: decision, partner_note: note || null, reviewed_by: userId, reviewed_at: new Date().toISOString(),
  }).eq("id", requestId).in("status", ["requested", "under_review"]);
  if (error) redirect("/partner/dashboard?error=Could%20not%20save%20cancellation%20review");
  redirect("/partner/dashboard?saved=cancellation_review");
}
