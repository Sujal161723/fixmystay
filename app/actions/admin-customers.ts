"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export async function setCustomerAccountFlag(formData: FormData) {
  const customerId = String(formData.get("customer_user_id") ?? "").trim();
  const operation = String(formData.get("operation") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(customerId) || !["block", "unblock"].includes(operation) || (operation === "block" && reason.length < 5) || reason.length > 500) {
    redirect("/admin/customers?error=Enter%20a%20valid%20action%20and%20reason");
  }
  const supabase = await createClient();
  const { data: claims, error: authError } = await supabase.auth.getClaims();
  const actorId = claims?.claims?.sub;
  if (authError || !actorId) redirect("/admin/login");
  const { data: roles, error: roleError } = await supabase.from("user_roles").select("user_id").eq("user_id", actorId).eq("role", "super_admin").is("hotel_id", null).limit(1);
  if (roleError || !roles?.length) redirect("/admin/login?error=Super%20Admin%20access%20required");

  const blocked = operation === "block";
  const { error } = await supabase.from("customer_account_flags").upsert({
    user_id: customerId, blocked, reason: blocked ? reason : null, updated_by: actorId, updated_at: new Date().toISOString(),
  }, { onConflict: "user_id" });
  if (error) redirect("/admin/customers?error=" + encodeURIComponent(error.message));
  const { error: auditError } = await supabase.from("admin_audit_logs").insert({
    actor_user_id: actorId, action: blocked ? "customer_account_blocked" : "customer_account_unblocked",
    entity_type: "customer_account", entity_id: customerId, details: { reason: blocked ? reason : null },
  });
  revalidatePath("/admin/customers");
  if (auditError) redirect("/admin/customers?error=Account%20updated%20but%20audit%20logging%20failed");
  redirect("/admin/customers?saved=" + operation);
}
