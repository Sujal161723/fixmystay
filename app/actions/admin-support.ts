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
  const userId = claims?.claims?.sub;
  if (!userId) redirect("/admin/login");

  const { data: roles } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", userId)
    .in("role", ["super_admin", "support_agent"])
    .limit(2);
  if (!roles?.length) redirect("/admin/login?error=Support%20access%20required");

  if (assignedTo) {
    const { data: assignee } = await supabase.from("user_roles").select("user_id").eq("user_id",assignedTo).eq("role","support_agent").is("hotel_id",null).maybeSingle();
    if (!assignee) redirect("/admin/support?error=Select%20an%20active%20support%20agent");
  }

  const { data: changed, error } = await supabase
    .from("support_tickets")
    .update({ status, priority, assigned_to: assignedTo || null })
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
    details: { status, priority, assigned_to: assignedTo || null },
  });
  if (auditError) redirect("/admin/support?error=Ticket%20saved%20but%20audit%20logging%20failed%3B%20contact%20support");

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
  const userId = claims?.claims?.sub;
  if (!userId) redirect("/admin/login");
  const { data: roles } = await supabase.from("user_roles").select("role").eq("user_id",userId).in("role",["super_admin","support_agent"]).limit(2);
  if (!roles?.length) redirect("/admin/login?error=Support%20access%20required");
  const { data: ticket } = await supabase.from("support_tickets").select("id").eq("id",ticketId).maybeSingle();
  if (!ticket) redirect("/admin/support?error=Ticket%20not%20found");
  const { error } = await supabase.from("support_ticket_messages").insert({ticket_id:ticketId,author_user_id:userId,message_type:messageType,body});
  if (error) redirect("/admin/support?error="+encodeURIComponent(error.message));
  const { error: auditError } = await supabase.from("admin_audit_logs").insert({
    actor_user_id:userId,action:messageType==="internal_note"?"support_internal_note_added":"support_staff_reply_recorded",
    entity_type:"support_ticket",entity_id:ticketId,details:{message_type:messageType}
  });
  if (auditError) redirect("/admin/support?error=Message%20saved%20but%20audit%20logging%20failed");
  revalidatePath("/admin/support");
  redirect("/admin/support?updated=1");
}
