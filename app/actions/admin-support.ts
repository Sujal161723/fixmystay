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
  const assignedTo = String(formData.get("assigned_to") ?? "").trim();

  if (!/^[0-9a-f-]{36}$/i.test(ticketId) || !allowedStatuses.includes(status) || !allowedPriorities.includes(priority) || (assignedTo && !/^[0-9a-f-]{36}$/i.test(assignedTo))) {
    redirect("/admin/support?error=Invalid%20ticket%20update");
  }

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) redirect("/admin/login");

  const { error } = await supabase.rpc("admin_update_support_ticket_with_audit", {
    p_ticket_id: ticketId,
    p_status: status,
    p_priority: priority,
    p_assigned_to: assignedTo || null,
  });

  if (error) redirect("/admin/support?error=" + encodeURIComponent(error.message));
  revalidatePath("/admin/support");
  revalidatePath("/admin/control-center");
  redirect("/admin/support?updated=1");
}

export async function addSupportTicketMessage(formData: FormData) {
  const ticketId = String(formData.get("ticket_id") ?? "").trim();
  const messageType = String(formData.get("message_type") ?? "").trim();
  const body = String(formData.get("body") ?? "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(ticketId) || !["internal_note","staff_reply"].includes(messageType) || !body || body.length > 10000) {
    redirect("/admin/support?error=Enter%20a%20valid%20ticket%20message");
  }

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) redirect("/admin/login");

  const { error } = await supabase.rpc("admin_add_support_ticket_message_with_audit", {
    p_ticket_id: ticketId,
    p_message_type: messageType,
    p_body: body,
  });

  if (error) redirect("/admin/support?error=" + encodeURIComponent(error.message));
  revalidatePath("/admin/support");
  redirect("/admin/support?updated=1");
}
