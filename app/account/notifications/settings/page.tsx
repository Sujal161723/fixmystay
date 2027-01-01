import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { saveNotificationPreferences } from "@/app/actions/notifications";

export default async function NotificationSettings({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string }> }) {
 const params=await searchParams; const supabase=await createClient(); const {data,error}=await supabase.auth.getClaims(); const userId=data?.claims?.sub;
 if(error||!userId) redirect("/login");
 
 const {data:preference}=await supabase.from("user_notification_preferences").select("in_app_enabled").eq("user_id",userId).maybeSingle();
 return <main className="auth-page"><section className="auth-card account-card"><Link className="text-link" href="/account/notifications">← Notifications</Link><p className="auth-kicker">NOTIFICATION SETTINGS</p><h1>Preferences</h1><p>Choose whether FIXMYSTAY creates booking updates in your in-app inbox.</p>{params.error&&<p className="auth-error">{params.error}</p>}{params.saved&&<p className="auth-success">Preferences saved.</p>}<form action={saveNotificationPreferences} className="partner-form"><input type="hidden" name="return_to" value="/account/notifications/settings"/><label><input type="checkbox" name="in_app_enabled" defaultChecked={preference?.in_app_enabled??true}/> Enable in-app booking notifications</label><button type="submit">Save preferences</button></form><p className="fineprint">Email, SMS and WhatsApp preferences will be available after those delivery channels are connected.</p></section></main>;
}
