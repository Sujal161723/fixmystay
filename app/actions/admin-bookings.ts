"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export async function adminReassignBookingRoom(formData: FormData) {
  const bookingId = String(formData.get("booking_id") ?? "").trim();
  const roomId = String(formData.get("room_id") ?? "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(bookingId) || !/^[0-9a-f-]{36}$/i.test(roomId)) {
    redirect("/admin/bookings?error=Select%20a%20valid%20booking%20and%20room");
  }

  const supabase = await createClient();
  const { data: claims, error: authError } = await supabase.auth.getClaims();
  if (authError || !claims?.claims?.sub) redirect("/admin/login");

  const { error } = await supabase.rpc("admin_reassign_booking_room", {
    p_booking_id: bookingId,
    p_room_id: roomId,
  });
  if (error) {
    redirect("/admin/bookings?error=" + encodeURIComponent(error.message));
  }

  revalidatePath("/admin/bookings");
  revalidatePath("/admin/dashboard");
  revalidatePath("/account");
  redirect("/admin/bookings?saved=reassigned");
}
