import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { saveNotificationPreferences } from "@/app/actions/notifications";

export default async function NotificationSettings({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string }> }) {
 const params=await searchParams; const supabase=await createClient(); const {data,error}=await supabase.auth.getClaims(); const userId=data?.claims?.sub;
 if(error||!userId) redirect("/partner/login");
 const {data:roles}=await supabase.from("user_roles").select("role,hotel_id").eq("user_id",userId); const {data:owned}=await supabase.from("hotels").select("id").eq("owner_user_id",userId).limit(1); if(!owned?.length&&!(roles??[]).some(r=>["hotel_owner","hotel_staff"].includes(r.role))) redirect("/partner/apply");
 const {data:preference}=await supabase.from("user_notification_preferences").select("in_app_enabled").eq("user_id",userId).maybeSingle();
 return <main className="partner-shell"><div className="partner-content"><Link className="text-link" href="/partner/notifications">← Notifications</Link><p className="auth-kicker">NOTIFICATION SETTINGS</p><h1>Preferences</h1><p>Choose whether FIXMYSTAY creates booking updates in your in-app inbox.</p>{params.error&&<p className="auth-error">{params.error}</p>}{params.saved&&<p className="auth-success">Preferences saved.</p>}<form action={saveNotificationPreferences} className="partner-form"><input type="hidden" name="return_to" value="/partner/notifications/settings"/><label><input type="checkbox" name="in_app_enabled" defaultChecked={preference?.in_app_enabled??true}/> Enable in-app booking notifications</label><button type="submit">Save preferences</button></form><p className="fineprint">Email, SMS and WhatsApp preferences will be available after those delivery channels are connected.</p></div></main>;
}
