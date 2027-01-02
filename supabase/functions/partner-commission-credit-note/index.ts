import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "https://esm.sh/@supabase/supabase-js@2.49.1";
import {PDFDocument,StandardFonts,rgb} from "https://esm.sh/pdf-lib@1.17.1";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, content-type"};
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return Response.json({error:"Method not allowed"},{status:405,headers:cors});
 const url=Deno.env.get("SUPABASE_URL")!,anon=Deno.env.get("SUPABASE_ANON_KEY")!,serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
 const auth=req.headers.get("Authorization");if(!auth)return Response.json({error:"Authentication required"},{status:401,headers:cors});
 const user=createClient(url,anon,{global:{headers:{Authorization:auth}},auth:{persistSession:false}});
 const {data:{user:actor},error:authError}=await user.auth.getUser();if(authError||!actor)return Response.json({error:"Invalid session"},{status:401,headers:cors});
 const body=await req.json().catch(()=>({}));const id=String(body.credit_note_id??"");if(!/^[0-9a-f-]{36}$/i.test(id))return Response.json({error:"Invalid credit note id"},{status:400,headers:cors});
 const {data:noteData,error:noteError}=await user.rpc("partner_get_own_commission_credit_note",{p_credit_note_id:id});const note=Array.isArray(noteData)?noteData[0]:noteData;
 if(noteError||!note)return Response.json({error:"Credit note access denied"},{status:403,headers:cors});
 const {data:invoiceData,error:invoiceError}=await user.rpc("partner_get_own_commission_invoice",{p_invoice_id:note.invoice_id});const invoice=Array.isArray(invoiceData)?invoiceData[0]:invoiceData;
 if(invoiceError||!invoice)return Response.json({error:"Original invoice access denied"},{status:403,headers:cors});
 const admin=createClient(url,serviceKey,{auth:{persistSession:false}});
 let path=note.pdf_storage_path as string|null;
 if(!path){
  const pdf=await PDFDocument.create();const page=pdf.addPage([595.28,841.89]);const font=await pdf.embedFont(StandardFonts.Helvetica);const bold=await pdf.embedFont(StandardFonts.HelveticaBold);
  const draw=(v:string,x:number,y:number,size=10,f=font)=>page.drawText(v,{x,y,size,font:f,color:rgb(.12,.16,.22),maxWidth:500});
  const money=(n:number)=>"INR "+(Number(n||0)/100).toLocaleString("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2});
  draw("FIXMYSTAY",48,790,22,bold);draw("GST CREDIT NOTE",48,765,14,bold);draw("Credit note: "+note.credit_note_number,48,735,10,bold);draw("Date: "+note.credit_note_date,390,735);
  draw("Original invoice: "+invoice.invoice_number,48,710,10,bold);draw("Reason: "+note.reason,48,680);
  draw("SUPPLIER",48,635,10,bold);draw(invoice.supplier_legal_name,48,617,10,bold);draw(invoice.supplier_gstin,48,601);draw(invoice.supplier_address,48,585);draw(invoice.supplier_state,48,569);
  draw("BILL TO",48,530,10,bold);draw(invoice.recipient_legal_name,48,512,10,bold);draw(invoice.recipient_gstin??"Unregistered",48,496);draw(invoice.recipient_address,48,480);draw(invoice.recipient_state,48,464);
  draw("Refund amount",48,420);draw(money(note.refund_amount_paise),430,420);
  draw("Commission taxable value reduction",48,395);draw(money(note.taxable_reduction_paise),430,395);
  draw("CGST reduction",48,370);draw(money(note.cgst_reduction_paise),430,370);
  draw("SGST reduction",48,350);draw(money(note.sgst_reduction_paise),430,350);
  draw("IGST reduction",48,330);draw(money(note.igst_reduction_paise),430,330);
  draw("Total tax reduction",48,290,10,bold);draw(money(note.total_tax_reduction_paise),430,290,10,bold);
  draw("Credit note total",48,260,13,bold);draw(money(note.credit_total_paise),420,260,13,bold);
  draw("This credit note is linked to the original platform commission invoice.",48,210,8);
  draw("Confirm applicable GST reporting and adjustment treatment with your tax adviser.",48,195,8);
  const bytes=await pdf.save();path=id+"/credit-note.pdf";
  const {error:uploadError}=await admin.storage.from("partner-invoices").upload(path,bytes,{contentType:"application/pdf",upsert:true});
  if(uploadError)return Response.json({error:"PDF storage failed: "+uploadError.message},{status:500,headers:cors});
  const {error:updateError}=await admin.from("partner_commission_credit_notes").update({pdf_storage_path:path,status:"pdf_ready"}).eq("id",id);
  if(updateError){await admin.storage.from("partner-invoices").remove([path]);return Response.json({error:"Credit note status update failed"},{status:500,headers:cors});}
 }
 const {data:hotelRef}=await admin.from("partner_commission_credit_notes").select("hotel_id").eq("id",id).single();
 const {data:hotel}=await admin.from("hotels").select("owner_user_id,name").eq("id",hotelRef?.hotel_id??"").maybeSingle();
 if(hotel?.owner_user_id){
  const title="FIXMYSTAY GST credit note is ready";
  const message="Credit note "+note.credit_note_number+" for "+hotel.name+" is ready. Open your Partner portal: "+(Deno.env.get("SITE_URL")??"https://fixmystay.in")+"/partner/credit-notes/"+id;
  const dedupeKey="commission-credit-note:"+id+":ready";
  const {data:createdNotice}=await admin.from("user_notifications").upsert(
   {user_id:hotel.owner_user_id,notification_type:"payment_invoice",title,body:message,dedupe_key:dedupeKey},
   {onConflict:"user_id,dedupe_key",ignoreDuplicates:true}
  ).select("id").maybeSingle();
  const {data:existingNotice}=createdNotice?.id?{data:null}:await admin.from("user_notifications").select("id").eq("user_id",hotel.owner_user_id).eq("dedupe_key",dedupeKey).maybeSingle();
  const notice=createdNotice??existingNotice;
  const {data:queued}=notice?.id?await admin.from("notification_email_outbox").select("id").eq("notification_id",notice.id).maybeSingle():{data:null};
  const secret=Deno.env.get("EMAIL_DISPATCH_SECRET");
  if(queued?.id&&secret){try{await fetch(url+"/functions/v1/notification-email-dispatch",{method:"POST",headers:{"Content-Type":"application/json","x-dispatch-secret":secret},body:"{}",signal:AbortSignal.timeout(20000)});}catch(_err){/* email remains queued for retry */}}
 }
 const {data:signed,error:signedError}=await admin.storage.from("partner-invoices").createSignedUrl(path,300);
 if(signedError||!signed?.signedUrl)return Response.json({error:"PDF link unavailable"},{status:500,headers:cors});
 return Response.json({credit_note_id:id,credit_note_number:note.credit_note_number,pdf_url:signed.signedUrl},{headers:cors});
});
