"use server";

import { randomUUID } from "crypto";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export async function uploadHotelKycDocument(fd: FormData) {
 const documentType=String(fd.get("document_type")??"").trim();
 const label=String(fd.get("document_label")??"").trim().slice(0,120);
 const file=fd.get("document");
 const allowed=["business_registration","owner_identity","address_proof","tax_document","other"];
 if(!allowed.includes(documentType)||!(file instanceof File)||file.size===0||file.size>10*1024*1024||!["application/pdf","image/jpeg","image/png","image/webp"].includes(file.type)) redirect("/partner/kyc?error=Upload%20PDF%20or%20JPG%2FPNG%2FWebP%20under%2010MB");
 const supabase=await createClient();const {data:claims,error:authError}=await supabase.auth.getClaims();const userId=claims?.claims?.sub;if(authError||!userId)redirect("/partner/login");
 const {data:owned}=await supabase.from("hotels").select("id").eq("owner_user_id",userId).order("created_at",{ascending:false}).limit(1);
 let hotelId=owned?.[0]?.id as string|undefined;
 if(!hotelId){const {data:roles}=await supabase.from("user_roles").select("hotel_id").eq("user_id",userId).eq("role","hotel_owner").limit(1);hotelId=roles?.[0]?.hotel_id;}
 if(!hotelId)redirect("/partner/apply?error=Hotel%20owner%20access%20required");
 const ext=file.type==="application/pdf"?"pdf":file.type==="image/png"?"png":file.type==="image/webp"?"webp":"jpg";
 const path=hotelId+"/"+randomUUID()+"."+ext;
 const {error:uploadError}=await supabase.storage.from("hotel-kyc").upload(path,file,{contentType:file.type,upsert:false});
 if(uploadError)redirect("/partner/kyc?error=Private%20document%20upload%20failed");
 const {error}=await supabase.from("hotel_kyc_documents").insert({hotel_id:hotelId,document_type:documentType,storage_path:path,document_label:label||null,verification_status:"pending",uploaded_by:userId});
 if(error){await supabase.storage.from("hotel-kyc").remove([path]);redirect("/partner/kyc?error=Document%20record%20could%20not%20be%20saved");}
 redirect("/partner/kyc?uploaded=1");
}
