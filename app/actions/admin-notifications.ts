"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export async function sendAdminNotification(formData:FormData) {
 const title=String(formData.get("title")??"").trim().slice(0,160);
 const body=String(formData.get("body")??"").trim().slice(0,2000);
 const audience=String(formData.get("audience")??"");
 if(!title||!body||!["customers","partners","all"].includes(audience)) redirect("/admin/notifications?error=Check%20the%20message%20fields");
 const supabase=await createClient();
 const {data:claims,error:authError}=await supabase.auth.getClaims(); const userId=claims?.claims?.sub;
 if(authError||!userId) redirect("/admin/login");
 const {data:role}=await supabase.from("user_roles").select("user_id").eq("user_id",userId).eq("role","super_admin").is("hotel_id",null).maybeSingle();
 if(!role) redirect("/admin/login?error=Super%20Admin%20access%20required");
 const ids=new Set<string>();
 if(audience==="customers"||audience==="all") {
  const {data,error}=await supabase.from("bookings").select("customer_user_id").not("customer_user_id","is",null).limit(5000);
  if(error) redirect("/admin/notifications?error="+encodeURIComponent(error.message));
  for(const row of data??[]) if(row.customer_user_id) ids.add(row.customer_user_id);
 }
 if(audience==="partners"||audience==="all") {
  const {data,error}=await supabase.from("hotels").select("owner_user_id").not("owner_user_id","is",null).limit(5000);
  if(error) redirect("/admin/notifications?error="+encodeURIComponent(error.message));
  for(const row of data??[]) if(row.owner_user_id) ids.add(row.owner_user_id);
 }
 if(!ids.size) redirect("/admin/notifications?error=No%20eligible%20recipients%20found");
 const userIds=[...ids]; let sent=0;
 for(let i=0;i<userIds.length;i+=250) {
  const chunk=userIds.slice(i,i+250);
  const {data:prefs,error:pErr}=await supabase.from("user_notification_preferences").select("user_id,in_app_enabled").in("user_id",chunk);
  if(pErr) redirect("/admin/notifications?error="+encodeURIComponent(pErr.message));
  const disabled=new Set((prefs??[]).filter(p=>!p.in_app_enabled).map(p=>p.user_id));
  const rows=chunk.filter(id=>!disabled.has(id)).map(id=>({user_id:id,notification_type:"admin_announcement",title,body}));
  if(rows.length) {
   const {error:insertError}=await supabase.from("user_notifications").insert(rows);
   if(insertError) redirect("/admin/notifications?error="+encodeURIComponent(insertError.message));
   sent+=rows.length;
  }
 }
 const {error:logError}=await supabase.from("admin_notification_campaigns").insert({title,body,audience,sent_count:sent,created_by:userId});
 if(logError) redirect("/admin/notifications?error=Sent%20but%20campaign%20logging%20failed");
 revalidatePath("/admin/notifications"); revalidatePath("/account/notifications"); revalidatePath("/partner/notifications");
 redirect("/admin/notifications?sent="+sent);
}
