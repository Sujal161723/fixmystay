"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export async function adminReassignBookingRoom(formData: FormData) {
  const bookingId = String(formData.get("booking_id") ?? "").trim();
  const roomId = String(formData.get("room_id") ?? "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(bookingId) || !/^[0-9a-f-]{36}$/i.test(roomId)) redirect("/admin/bookings?error=Select%20a%20valid%20booking%20and%20room");
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (!userId) redirect("/admin/login");
  const { data: role } = await supabase.from("user_roles").select("user_id").eq("user_id", userId).eq("role", "super_admin").is("hotel_id", null).maybeSingle();
  if (!role) redirect("/admin/login?error=Super%20Admin%20access%20required");

  const { data: booking, error: bookingError } = await supabase.from("bookings")
    .select("id,hotel_id,room_id,rate_plan_id,status")
    .eq("id", bookingId).maybeSingle();
  if (bookingError || !booking) redirect("/admin/bookings?error=Booking%20not%20found");
  if (!["hold", "confirmed"].includes(booking.status)) redirect("/admin/bookings?error=Only%20held%20or%20confirmed%20bookings%20can%20be%20reassigned");

  const [{ data: currentRoom }, { data: targetRoom }] = await Promise.all([
    supabase.from("rooms").select("room_category_id").eq("id", booking.room_id).eq("hotel_id", booking.hotel_id).maybeSingle(),
    supabase.from("rooms").select("id,room_category_id,operational_status,active").eq("id", roomId).eq("hotel_id", booking.hotel_id).maybeSingle(),
  ]);
  if (!currentRoom || !targetRoom || !targetRoom.active || !["ready", "available"].includes(targetRoom.operational_status)) {
    redirect("/admin/bookings?error=Target%20room%20must%20be%20active%20and%20ready%20in%20the%20same%20hotel");
  }
  let categoryId = currentRoom.room_category_id;
  if (booking.rate_plan_id) {
    const { data: rate } = await supabase.from("rate_plans").select("room_category_id").eq("id", booking.rate_plan_id).eq("hotel_id", booking.hotel_id).maybeSingle();
    if (rate?.room_category_id) categoryId = rate.room_category_id;
  }
  if (targetRoom.room_category_id !== categoryId) redirect("/admin/bookings?error=Target%20room%20must%20match%20the%20booked%20category");

  const { data: changed, error } = await supabase.from("bookings").update({ room_id: roomId }).eq("id", bookingId).in("status", ["hold", "confirmed"]).select("id").maybeSingle();
  if (error) redirect("/admin/bookings?error=" + encodeURIComponent(error.message));
  if (!changed) redirect("/admin/bookings?error=Booking%20was%20updated%20by%20another%20operator");
  await supabase.from("admin_audit_logs").insert({
    actor_user_id: userId, action: "booking_room_reassigned", entity_type: "booking", entity_id: bookingId,
    details: { previous_room_id: booking.room_id, new_room_id: roomId },
  });
  revalidatePath("/admin/bookings");
  revalidatePath("/admin/dashboard");
  redirect("/admin/bookings?saved=reassigned");
}
