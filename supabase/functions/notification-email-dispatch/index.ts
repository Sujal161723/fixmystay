import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-dispatch-secret" };

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: cors });
  const secret = Deno.env.get("EMAIL_DISPATCH_SECRET");
  const apiKey = Deno.env.get("RESEND_API_KEY");
  const from = Deno.env.get("EMAIL_FROM");
  if (!secret || !apiKey || !from) return Response.json({ error: "Email provider is not configured" }, { status: 503, headers: cors });
  if (req.headers.get("x-dispatch-secret") !== secret) return Response.json({ error: "Unauthorized" }, { status: 401, headers: cors });
  const url = Deno.env.get("SUPABASE_URL")!;
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const headers = { apikey: service, Authorization: `Bearer ${service}`, "Content-Type": "application/json" };
  // Recover jobs abandoned by a crashed worker. Normal provider calls are time-limited below.
  const staleBefore = new Date(Date.now() - 15 * 60 * 1000).toISOString();
  const recovery = await fetch(`${url}/rest/v1/notification_email_outbox?status=eq.sending&updated_at=lt.${encodeURIComponent(staleBefore)}`, {
    method: "PATCH",
    headers,
    body: JSON.stringify({ status: "queued", next_attempt_at: new Date().toISOString(), last_error: "Recovered after stale processing lease", updated_at: new Date().toISOString() }),
  });
  if (!recovery.ok) return Response.json({ error: "Could not recover stale email jobs" }, { status: 502, headers: cors });
  const dueRes = await fetch(`${url}/rest/v1/notification_email_outbox?status=eq.queued&next_attempt_at=lte.${encodeURIComponent(new Date().toISOString())}&select=id,notification_id,user_id,attempts&order=created_at.asc&limit=50`, { headers });
  if (!dueRes.ok) return Response.json({ error: "Could not load email queue" }, { status: 502, headers: cors });
  const jobs = await dueRes.json();
  let sent = 0, failed = 0;
  for (const job of jobs) {
    const claim = await fetch(`${url}/rest/v1/notification_email_outbox?id=eq.${job.id}&status=eq.queued`, { method: "PATCH", headers: { ...headers, Prefer: "return=representation" }, body: JSON.stringify({ status: "sending", attempts: job.attempts + 1, updated_at: new Date().toISOString() }) });
    const claimed = claim.ok ? await claim.json() : [];
    if (!claimed.length) continue;
    try {
      const userRes = await fetch(`${url}/auth/v1/admin/users/${job.user_id}`, { headers: { apikey: service, Authorization: `Bearer ${service}` } });
      if (!userRes.ok) throw new Error("Could not resolve recipient account");
      const user = await userRes.json();
      if (!user.email) throw new Error("Recipient has no email address");
      const noteRes = await fetch(`${url}/rest/v1/user_notifications?id=eq.${job.notification_id}&select=title,body`, { headers });
      if (!noteRes.ok) throw new Error("Could not load notification");
      const notes = await noteRes.json(); const note = notes[0];
      if (!note) throw new Error("Notification no longer exists");
      const html = `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#172033"><h2>FIXMYSTAY</h2><h3>${escapeHtml(note.title)}</h3><p>${escapeHtml(note.body)}</p><p style="color:#64748b;font-size:12px">You received this email because email notifications are enabled in your FIXMYSTAY preferences.</p></div>`;
      const sendRes = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" }, body: JSON.stringify({ from, to: [user.email], subject: note.title, html }), signal: AbortSignal.timeout(20000) });
      const payload = await sendRes.json();
      if (!sendRes.ok) throw new Error(payload.message ?? "Email provider rejected the message");
      await fetch(`${url}/rest/v1/notification_email_outbox?id=eq.${job.id}`, { method: "PATCH", headers, body: JSON.stringify({ status: "sent", provider_message_id: payload.id ?? null, sent_at: new Date().toISOString(), updated_at: new Date().toISOString(), last_error: null }) });
      sent++;
    } catch (err) {
      const message = err instanceof Error ? err.message : "Email delivery failed";
      const terminal = job.attempts + 1 >= 5;
      await fetch(`${url}/rest/v1/notification_email_outbox?id=eq.${job.id}`, { method: "PATCH", headers, body: JSON.stringify({ status: terminal ? "failed" : "queued", last_error: message.slice(0, 500), next_attempt_at: new Date(Date.now() + Math.min(60, 2 ** (job.attempts + 1)) * 60000).toISOString(), updated_at: new Date().toISOString() }) });
      failed++;
    }
  }
  return Response.json({ processed: jobs.length, sent, failed }, { headers: cors });
});

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
