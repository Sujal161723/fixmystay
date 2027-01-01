import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { PartnerWorkspaceShell } from "@/components/partner/partner-workspace-shell";
import { markNotificationsRead } from "@/app/actions/notifications";

export default async function PartnerNotifications({ searchParams }: { searchParams: Promise<{ read?: string; error?: string }> }) {
  const params = await searchParams;
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (error || !userId) redirect("/partner/login");
  const { data: roles } = await supabase.from("user_roles").select("role,hotel_id").eq("user_id", userId);
  const { data: owned } = await supabase.from("hotels").select("id,name,status").eq("owner_user_id", userId).order("created_at", { ascending: false }).limit(1);
  let hotel = owned?.[0] ?? null;
  if (!hotel) {
    const hotelId = (roles ?? []).find((role) => ["hotel_owner", "hotel_staff"].includes(role.role))?.hotel_id;
    if (hotelId) {
      const { data: assigned } = await supabase.from("hotels").select("id,name,status").eq("id", hotelId).maybeSingle();
      hotel = assigned;
    }
  }
  if (!hotel) redirect("/partner/apply");
  const { data: items, error: listError } = await supabase.from("user_notifications").select("id,booking_id,notification_type,title,body,read_at,created_at").eq("user_id", userId).order("created_at", { ascending: false }).limit(100);
  const unread = (items ?? []).filter((item) => !item.read_at).length;
  return <PartnerWorkspaceShell active="/partner/notifications" hotelName={hotel.name} hotelStatus={hotel.status}>
    <div className="partner-heading"><div><p className="auth-kicker">BOOKING OPERATIONS</p><h1>Notifications</h1><p>Booking and stay activity for your partner account. {unread} unread.</p></div></div>
    {params.error && <p className="auth-error">{params.error}</p>}{params.read && <p className="auth-success">Unread notifications marked as read.</p>}{listError && <p className="auth-error">{listError.message}</p>}
    {unread > 0 && <form action={markNotificationsRead}><input type="hidden" name="return_to" value="/partner/notifications"/><button type="submit">Mark all as read</button></form>}
    <Link className="text-link" href="/partner/notifications/settings">Notification preferences →</Link>
    <section className="partner-panel"><div className="partner-list">{(items ?? []).map((item) => <article className="partner-list-row" key={item.id}><div><strong>{item.title}</strong><small>{item.read_at ? "Read" : "Unread"} · {new Date(item.created_at).toLocaleString("en-IN")}</small><p>{item.body}</p>{item.booking_id && <Link className="text-link" href="/partner/bookings">Open partner bookings →</Link>}</div>{!item.read_at && <form action={markNotificationsRead}><input type="hidden" name="notification_id" value={item.id}/><input type="hidden" name="return_to" value="/partner/notifications"/><button type="submit">Mark as read</button></form>}</article>)}{!items?.length && <p className="empty-note">No notifications yet. Booking updates will appear here.</p>}</div></section>
  </PartnerWorkspaceShell>;
}
