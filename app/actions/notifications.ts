"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export async function saveNotificationPreferences(formData: FormData) {
  const returnTo = String(formData.get("return_to") ?? "") === "/partner/notifications/settings" ? "/partner/notifications/settings" : "/account/notifications/settings";
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (error || !userId) redirect(returnTo.startsWith("/partner") ? "/partner/login" : "/login");
  const enabled = formData.get("in_app_enabled") === "on";
  const { error: saveError } = await supabase.from("user_notification_preferences").upsert({ user_id: userId, in_app_enabled: enabled, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  if (saveError) redirect(returnTo + "?error=" + encodeURIComponent(saveError.message));
  revalidatePath("/account/notifications");
  revalidatePath("/partner/notifications");
  revalidatePath(returnTo);
  redirect(returnTo + "?saved=1");
}

export async function markNotificationsRead(formData: FormData) {
  const id = String(formData.get("notification_id") ?? "").trim();
  const requestedReturn = String(formData.get("return_to") ?? "");
  const returnTo = requestedReturn === "/partner/notifications" ? "/partner/notifications" : "/account/notifications";
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims?.sub) redirect(returnTo.startsWith("/partner") ? "/partner/login" : "/login");
  let query = supabase.from("user_notifications").update({ read_at: new Date().toISOString() }).eq("user_id", data.claims.sub).is("read_at", null);
  if (id) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) redirect(returnTo + "?error=Invalid%20notification");
    query = query.eq("id", id);
  }
  const { error: updateError } = await query;
  if (updateError) redirect(returnTo + "?error=" + encodeURIComponent(updateError.message));
  revalidatePath("/account/notifications");
  revalidatePath("/partner/notifications");
  redirect(returnTo + "?read=1");
}
