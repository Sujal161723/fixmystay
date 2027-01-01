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
 const {data:owned,error:ownedError}=await supabase.from("hotels").select("id,status").eq("owner_user_id",userId).order("created_at",{ascending:false}).limit(2);
 if(ownedError)redirect("/partner/kyc?error=Property%20ownership%20could%20not%20be%20verified");
 if((owned??[]).length>1)redirect("/partner/dashboard?error=Multiple%20properties%20found.%20Select%20the%20correct%20property%20with%20support%20before%20uploading%20KYC");
 let hotelId=owned?.[0]?.id as string|undefined;
 let hotelStatus=owned?.[0]?.status as string|undefined;
 if(!hotelId){
  const {data:roles,error:roleError}=await supabase.from("user_roles").select("hotel_id").eq("user_id",userId).eq("role","hotel_owner").limit(2);
  if(roleError)redirect("/partner/kyc?error=Hotel%20owner%20access%20could%20not%20be%20verified");
  if((roles??[]).length>1)redirect("/partner/dashboard?error=Multiple%20property%20assignments%20found.%20Contact%20support");
  hotelId=roles?.[0]?.hotel_id??undefined;
  if(hotelId){
   const {data:assigned,error:assignedError}=await supabase.from("hotels").select("status").eq("id",hotelId).maybeSingle();
   if(assignedError||!assigned)redirect("/partner/kyc?error=Assigned%20property%20could%20not%20be%20verified");
   hotelStatus=assigned.status;
  }
 }
 if(!hotelId)redirect("/partner/apply?error=Hotel%20owner%20access%20required");
 if(hotelStatus==="approved")redirect("/partner/dashboard?error=Approved%20properties%20cannot%20replace%20KYC%20documents%20without%20admin%20reopening%20the%20review");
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
 const {data:owned,error:ownedError}=await supabase.from("hotels").select("id,name,address,city,description,status").eq("owner_user_id",userId).order("created_at",{ascending:false}).limit(2);
 if(ownedError)redirect("/partner/kyc?error=Property%20ownership%20could%20not%20be%20verified");
 if((owned??[]).length>1)redirect("/partner/dashboard?error=Multiple%20properties%20found.%20Contact%20support%20to%20select%20the%20correct%20property");
 let hotel: {id:string;name:string;address:string;city:string;description:string;status:string} | null = owned?.[0] ?? null;
 if(!hotel){
  const {data:roles,error:roleError}=await supabase.from("user_roles").select("hotel_id").eq("user_id",userId).eq("role","hotel_owner").limit(2);
  if(roleError)redirect("/partner/kyc?error=Hotel%20owner%20access%20could%20not%20be%20verified");
  if((roles??[]).length>1)redirect("/partner/dashboard?error=Multiple%20property%20assignments%20found.%20Contact%20support");
  if(roles?.[0]?.hotel_id){
   const {data,error:hotelError}=await supabase.from("hotels").select("id,name,address,city,description,status").eq("id",roles[0].hotel_id).maybeSingle();
   if(hotelError)redirect("/partner/kyc?error=Assigned%20property%20could%20not%20be%20verified");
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
 const notApproved=required.filter(type=>{
  const latest=docs?.find(doc=>doc.document_type===type);
  return latest?.verification_status!=="approved";
 });
 if(notApproved.length) redirect("/partner/kyc?error="+encodeURIComponent("The latest version of every required document must be approved by FIXMYSTAY before submission: "+notApproved.join(", ")));
 const {error}=await supabase.from("hotels").update({status:"pending_review"}).eq("id",hotel.id).neq("status","approved");
 if(error) redirect("/partner/kyc?error=Property%20could%20not%20be%20submitted%20for%20review");
 redirect("/partner/kyc?submitted=1");
}
