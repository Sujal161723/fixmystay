"use server";

import { randomUUID } from "crypto";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export async function uploadHotelKycDocument(fd: FormData) {
 const documentType=String(fd.get("document_type")??"").trim();
 const label=String(fd.get("document_label")??"").trim().slice(0,120);
 const file=fd.get("document");
 const allowed=["business_registration","owner_identity","address_proof","tax_document","cancelled_cheque","other"];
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


export async function submitPropertyForReview() {
 const supabase=await createClient();
 const {data:claims,error:authError}=await supabase.auth.getClaims();
 const userId=claims?.claims?.sub;
 if(authError||!userId) redirect("/partner/login");
 const {data:owned}=await supabase.from("hotels").select("id,name,address,city,description,status").eq("owner_user_id",userId).order("created_at",{ascending:false}).limit(1);
 let hotel=owned?.[0]??null;
 if(!hotel){
  const {data:role}=await supabase.from("user_roles").select("hotel_id").eq("user_id",userId).eq("role","hotel_owner").limit(1).maybeSingle();
  if(role?.hotel_id){
   const {data}=await supabase.from("hotels").select("id,name,address,city,description,status").eq("id",role.hotel_id).maybeSingle();
   hotel=data;
  }
 }
 if(!hotel) redirect("/partner/apply?error=Hotel%20owner%20access%20required");
 if(hotel.status==="approved") redirect("/partner/dashboard?error=Your%20property%20is%20already%20approved");
 if(!hotel.name?.trim()||!hotel.address?.trim()||!hotel.city?.trim()||!hotel.description?.trim()){
  redirect("/partner/kyc?error=Complete%20your%20property%20name%2C%20address%2C%20city%20and%20description%20before%20submission");
 }
 const {data:docs,error:docsError}=await supabase.from("hotel_kyc_documents").select("document_type,verification_status,created_at").eq("hotel_id",hotel.id).order("created_at",{ascending:false});
 if(docsError) redirect("/partner/kyc?error=KYC%20documents%20could%20not%20be%20checked");
 const required=["business_registration","owner_identity","address_proof"];
 const missing=required.filter(type=>!docs?.some(doc=>doc.document_type===type));
 if(missing.length) redirect("/partner/kyc?error="+encodeURIComponent("Upload all required documents before submission: "+missing.join(", ")));
 const rejected=required.filter(type=>{
  const latest=docs?.find(doc=>doc.document_type===type);
  return latest?.verification_status==="rejected";
 });
 if(rejected.length) redirect("/partner/kyc?error="+encodeURIComponent("Replace rejected documents before submission: "+rejected.join(", ")));
 const {error}=await supabase.from("hotels").update({status:"pending_review"}).eq("id",hotel.id).neq("status","approved");
 if(error) redirect("/partner/kyc?error=Property%20could%20not%20be%20submitted%20for%20review");
 redirect("/partner/kyc?submitted=1");
}
