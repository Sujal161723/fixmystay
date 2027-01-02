"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

function field(data: FormData, key: string) {
  return String(data.get(key) ?? "").trim();
}

function indiaDateTime(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;

  const [, yearText, monthText, dayText, hourText, minuteText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);

  // Date parsing can normalize impossible dates such as February 31.
  const calendarDate = new Date(Date.UTC(year, month - 1, day, hour, minute));
  if (
    calendarDate.getUTCFullYear() !== year ||
    calendarDate.getUTCMonth() !== month - 1 ||
    calendarDate.getUTCDate() !== day ||
    hour > 23 ||
    minute > 59
  ) return null;

  const date = new Date(value + ":00+05:30");
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export async function createBookingHold(formData: FormData) {
  const hotelId = field(formData, "hotel_id");
  const roomId = field(formData, "room_id");
  const ratePlanId = field(formData, "rate_plan_id");
  const checkIn = indiaDateTime(field(formData, "check_in"));
  const guestName = field(formData, "guest_name");
  const guestPhone = field(formData, "guest_phone");
  const requestedReturn = field(formData, "return_to");
  const returnTo = requestedReturn.startsWith("/hotels/") && !requestedReturn.startsWith("//") ? requestedReturn : "/search";

  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(hotelId) || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(roomId) || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(ratePlanId) || !checkIn || guestName.length < 2 || !/^[6-9]\d{9}$/.test(guestPhone)) {
    redirect("/search?error=Please%20enter%20valid%20booking%20details");
  }

  const supabase = await createClient();
  const { data: claims, error: authError } = await supabase.auth.getClaims();
  if (authError || !claims?.claims?.sub) redirect("/login?next=%2Fsearch");
  const customerId = claims.claims.sub;
  const { data: accountFlag, error: flagError } = await supabase.from("customer_account_flags").select("blocked").eq("user_id", customerId).maybeSingle();
  if (flagError || accountFlag?.blocked) redirect("/account?error=Your%20account%20is%20restricted.%20Please%20contact%20FIXMYSTAY%20support.");

  const { data, error } = await supabase.rpc("customer_create_booking_hold", {
    p_hotel_id: hotelId,
    p_room_id: roomId,
    p_rate_plan_id: ratePlanId,
    p_check_in: checkIn,
    p_guest_name: guestName,
    p_guest_phone: guestPhone,
  });

  if (error || !data?.[0]?.booking_id) {
    redirect(returnTo + (returnTo.includes("?") ? "&" : "?") + "error=" + encodeURIComponent("Could not create booking hold. Please check availability and try again."));
  }
  redirect("/account/bookings/" + data[0].booking_id);
}
