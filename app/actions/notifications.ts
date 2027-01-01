"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export async function markNotificationsRead(formData: FormData) {
  const id = String(formData.get("notification_id") ?? "").trim();
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims?.sub) redirect("/login");
  let query = supabase.from("user_notifications").update({ read_at: new Date().toISOString() }).eq("user_id", data.claims.sub).is("read_at", null);
  if (id) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) redirect("/account/notifications?error=Invalid%20notification");
    query = query.eq("id", id);
  }
  const { error: updateError } = await query;
  if (updateError) redirect("/account/notifications?error=" + encodeURIComponent(updateError.message));
  revalidatePath("/account/notifications");
  revalidatePath("/partner/notifications");
  redirect("/account/notifications?read=1");
}
