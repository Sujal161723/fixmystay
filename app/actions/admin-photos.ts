"use server";

import { randomUUID } from "crypto";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export async function adminUploadHotelPhoto(fd: FormData) {
  const hotelId=String(fd.get("hotel_id")??"").trim();
  const file=fd.get("photo");
  const caption=String(fd.get("caption")??"").trim().slice(0,200);
  if(!hotelId || !(file instanceof File) || file.size===0) redirect("/admin/hotels/"+hotelId+"?error=Choose%20an%20image");
  if(file.size>10*1024*1024 || !["image/jpeg","image/png","image/webp"].includes(file.type)) redirect("/admin/hotels/"+hotelId+"?error=Use%20JPG%2C%20PNG%20or%20WebP%20under%2010MB");
  const supabase=await createClient();
  const {data:claims,error:authError}=await supabase.auth.getClaims();
  const userId=claims?.claims?.sub;
  if(authError||!userId) redirect("/admin/login");
  const {data:role}=await supabase.from("user_roles").select("user_id").eq("user_id",userId).eq("role","super_admin").is("hotel_id",null).maybeSingle();
  if(!role) redirect("/admin/login?error=Super%20Admin%20required");
  const {data:hotel}=await supabase.from("hotels").select("id").eq("id",hotelId).maybeSingle();
  if(!hotel) redirect("/admin/dashboard?error=Hotel%20not%20found");
  const ext=file.type==="image/png"?"png":file.type==="image/webp"?"webp":"jpg";
  const path=hotelId+"/"+randomUUID()+"."+ext;
  const {error:uploadError}=await supabase.storage.from("hotel-photos").upload(path,file,{contentType:file.type,upsert:false});
  if(uploadError) redirect("/admin/hotels/"+hotelId+"?error=Photo%20upload%20failed");
  const {error:rowError}=await supabase.from("hotel_photos").insert({hotel_id:hotelId,storage_path:path,caption:caption||null,is_primary:false});
  if(rowError) {
    await supabase.storage.from("hotel-photos").remove([path]);
    redirect("/admin/hotels/"+hotelId+"?error=Photo%20record%20could%20not%20be%20saved");
  }
  await supabase.from("admin_audit_logs").insert({actor_user_id:userId,action:"hotel_photo_uploaded",entity_type:"hotel",entity_id:hotelId,details:{storage_path:path}});
  redirect("/admin/hotels/"+hotelId+"?saved=photo");
}
