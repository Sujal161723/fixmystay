import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { markNotificationsRead } from "@/app/actions/notifications";

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<{ read?: string; error?: string }> }) {
  const params = await searchParams;
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (error || !userId) redirect("/login");
  const { data: items, error: listError } = await supabase.from("user_notifications").select("id,booking_id,notification_type,title,body,read_at,created_at").eq("user_id", userId).order("created_at", { ascending: false }).limit(100);
  const unread = (items ?? []).filter((item) => !item.read_at).length;
  return <main className="auth-page"><section className="auth-card account-card">
    <p className="auth-kicker">FIXMYSTAY INBOX</p><h1>Notifications</h1><p>Booking updates for your FIXMYSTAY account. {unread} unread.</p>
    {params.error && <p className="auth-error">{params.error}</p>}{params.read && <p className="auth-success">Unread notifications marked as read.</p>}{listError && <p className="auth-error">{listError.message}</p>}
    {unread > 0 && <form action={markNotificationsRead}><button type="submit">Mark all as read</button></form>}
    <Link className="back-link" href="/account/notifications/settings">Notification preferences →</Link>
    <div className="account-bookings">{(items ?? []).map((item) => <article className="account-booking" key={item.id}>
      <div><strong>{item.title}</strong><span className={"booking-status " + (item.read_at ? "booking-checked_out" : "booking-confirmed")}>{item.read_at ? "Read" : "Unread"}</span></div>
      <p>{item.body}</p><p>{new Date(item.created_at).toLocaleString("en-IN")}</p>
      {item.booking_id && <Link href={item.booking_id ? "/account/bookings/" + item.booking_id : "/account"}>Open booking →</Link>}
      {!item.read_at && <form action={markNotificationsRead}><input type="hidden" name="notification_id" value={item.id}/><button type="submit">Mark as read</button></form>}
    </article>)}{!items?.length && <p className="empty-note">No notifications yet. Booking updates will appear here.</p>}</div>
    <Link className="back-link" href="/account">Back to account</Link>
  </section></main>;
}
