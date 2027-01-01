"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

const allowedStatuses = ["open", "in_progress", "waiting_customer", "resolved", "closed"];
const allowedPriorities = ["low", "normal", "high", "urgent"];

export async function updateSupportTicket(formData: FormData) {
  const ticketId = String(formData.get("ticket_id") ?? "").trim();
  const status = String(formData.get("status") ?? "").trim();
  const priority = String(formData.get("priority") ?? "").trim();

  if (!/^[0-9a-f-]{36}$/i.test(ticketId) || !allowedStatuses.includes(status) || !allowedPriorities.includes(priority)) {
    redirect("/admin/support?error=Invalid%20ticket%20update");
  }

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (!userId) redirect("/admin/login");

  const { data: roles } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", userId)
    .in("role", ["super_admin", "support_agent"])
    .limit(2);
  if (!roles?.length) redirect("/admin/login?error=Support%20access%20required");

  const { data: changed, error } = await supabase
    .from("support_tickets")
    .update({ status, priority })
    .eq("id", ticketId)
    .select("id")
    .maybeSingle();

  if (error) redirect("/admin/support?error=" + encodeURIComponent(error.message));
  if (!changed) redirect("/admin/support?error=Ticket%20not%20found%20or%20access%20denied");
  const { error: auditError } = await supabase.from("admin_audit_logs").insert({
    actor_user_id: userId,
    action: "support_ticket_updated",
    entity_type: "support_ticket",
    entity_id: ticketId,
    details: { status, priority },
  });
  if (auditError) redirect("/admin/support?error=Ticket%20saved%20but%20audit%20logging%20failed%3B%20contact%20support");

  revalidatePath("/admin/support");
  revalidatePath("/admin/control-center");
  redirect("/admin/support?updated=1");
}
