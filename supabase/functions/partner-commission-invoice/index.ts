import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { PDFDocument, StandardFonts, rgb } from "https://esm.sh/pdf-lib@1.17.1";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, content-type"};
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return Response.json({error:"Method not allowed"},{status:405,headers:cors});
 const url=Deno.env.get("SUPABASE_URL")!,anon=Deno.env.get("SUPABASE_ANON_KEY")!,serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
 const auth=req.headers.get("Authorization");if(!auth)return Response.json({error:"Authentication required"},{status:401,headers:cors});
 const userClient=createClient(url,anon,{global:{headers:{Authorization:auth}},auth:{persistSession:false}});
 const {data:{user},error:userErr}=await userClient.auth.getUser();if(userErr||!user)return Response.json({error:"Invalid session"},{status:401,headers:cors});
 const body=await req.json().catch(()=>({}));const payoutId=String(body.payout_id??"");if(!/^[0-9a-f-]{36}$/i.test(payoutId))return Response.json({error:"Invalid payout id"},{status:400,headers:cors});
 const {data:invoiceId,error:createErr}=await userClient.rpc("partner_create_commission_invoice",{p_payout_id:payoutId});
 if(createErr||!invoiceId)return Response.json({error:createErr?.message??"Invoice could not be generated"},{status:400,headers:cors});
 const {data:invoice,error:readErr}=await userClient.rpc("partner_get_own_commission_invoice",{p_invoice_id:invoiceId});
 const row=Array.isArray(invoice)?invoice[0]:invoice;if(readErr||!row)return Response.json({error:"Invoice access denied"},{status:403,headers:cors});
 const admin=createClient(url,serviceKey,{auth:{persistSession:false}});
 const {data:existing}=await admin.from("partner_commission_invoices").select("pdf_storage_path,status,email_queued_at").eq("id",invoiceId).maybeSingle();
 let path=existing?.pdf_storage_path as string|null;
 if(!path){
  const pdf=await PDFDocument.create();const page=pdf.addPage([595.28,841.89]);const font=await pdf.embedFont(StandardFonts.Helvetica);const bold=await pdf.embedFont(StandardFonts.HelveticaBold);
  const draw=(txt:string,x:number,y:number,size=10,f=font)=>page.drawText(txt,{x,y,size,font:f,color:rgb(0.12,0.16,0.22),maxWidth:500});
  const money=(n:number)=>"INR "+(Number(n||0)/100).toLocaleString("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2});
  draw("FIXMYSTAY",48,790,22,bold);draw("TAX INVOICE - PLATFORM COMMISSION",48,765,12,bold);draw("Invoice: "+row.invoice_number,48,735,10,bold);draw("Date: "+row.invoice_date,390,735,10);
  draw("SUPPLIER",48,690,10,bold);draw(row.supplier_legal_name,48,672,10,bold);draw(row.supplier_gstin,48,656);draw(row.supplier_address,48,640);draw(row.supplier_state,48,624);
  draw("BILL TO",48,585,10,bold);draw(row.recipient_legal_name,48,567,10,bold);draw(row.recipient_gstin??"GSTIN: Unregistered",48,551);draw(row.recipient_address,48,535);draw(row.recipient_state,48,519);
  draw("Description",48,475,10,bold);draw("SAC: "+row.sac_code+" · Platform commission for settlement "+payoutId,48,455);draw("Taxable value",48,420,10,bold);draw(money(row.taxable_value_paise),430,420,10,bold);
  draw("GST rate: "+(Number(row.gst_rate_bps)/100)+"%",48,395);draw("CGST",48,370);draw(money(row.cgst_paise),430,370);draw("SGST",48,350);draw(money(row.sgst_paise),430,350);draw("IGST",48,330);draw(money(row.igst_paise),430,330);
  draw("Total GST",48,290,10,bold);draw(money(row.total_tax_paise),430,290,10,bold);draw("Invoice total",48,260,13,bold);draw(money(row.invoice_total_paise),420,260,13,bold);
  draw("This invoice reflects the supplier GST configuration and partner place of supply recorded at issue time.",48,210,8);draw("Please consult your tax adviser for applicable accounting and input tax credit treatment.",48,195,8);
  const bytes=await pdf.save();path=invoiceId+"/commission-invoice.pdf";
  const {error:upErr}=await admin.storage.from("partner-invoices").upload(path,bytes,{contentType:"application/pdf",upsert:true});
  if(upErr)return Response.json({error:"PDF storage failed: "+upErr.message},{status:500,headers:cors});
  const {error:saveErr}=await admin.from("partner_commission_invoices").update({pdf_storage_path:path,status:"pdf_ready",updated_at:new Date().toISOString()}).eq("id",invoiceId);
  if(saveErr){await admin.storage.from("partner-invoices").remove([path]);return Response.json({error:"Invoice record could not be updated after PDF generation."},{status:500,headers:cors});}
 }
 const {data:hotel}=await admin.from("hotels").select("owner_user_id,name").eq("id",(await admin.from("partner_commission_invoices").select("hotel_id").eq("id",invoiceId).single()).data?.hotel_id??"").maybeSingle();
 if(hotel?.owner_user_id){
  const link=Deno.env.get("SITE_URL")??"https://fixmystay.in";
  const title="Your FIXMYSTAY commission GST invoice is ready";
  const bodyText="Your commission tax invoice "+row.invoice_number+" for "+hotel.name+" is ready. Open the Partner portal: "+link+"/partner/invoices/"+invoiceId;
  const dedupeKey="commission-invoice:"+invoiceId+":ready";
  const {data:createdNotice}=await admin.from("user_notifications").upsert(
   {user_id:hotel.owner_user_id,notification_type:"payment_invoice",title,body:bodyText,dedupe_key:dedupeKey},
   {onConflict:"user_id,dedupe_key",ignoreDuplicates:true}
  ).select("id").maybeSingle();
  const {data:existingNotice}=createdNotice?.id?{data:null}:await admin.from("user_notifications").select("id").eq("user_id",hotel.owner_user_id).eq("dedupe_key",dedupeKey).maybeSingle();
  const notice=createdNotice??existingNotice;
  const {data:queued}=notice?.id?await admin.from("notification_email_outbox").select("id").eq("notification_id",notice.id).maybeSingle():{data:null};
  const dispatchSecret=Deno.env.get("EMAIL_DISPATCH_SECRET");
  if(queued?.id&&dispatchSecret){try{await fetch(url+"/functions/v1/notification-email-dispatch",{method:"POST",headers:{"Content-Type":"application/json","x-dispatch-secret":dispatchSecret},body:"{}",signal:AbortSignal.timeout(20000)});}catch(_err){/* queued email remains available for the next dispatcher run */}}
  if(queued?.id){
   await admin.from("partner_commission_invoices").update({status:"email_queued",email_queued_at:new Date().toISOString()}).eq("id",invoiceId);
  }
 }
 const {data:signed,error:signedErr}=await admin.storage.from("partner-invoices").createSignedUrl(path!,300);
 if(signedErr||!signed?.signedUrl)return Response.json({error:"Invoice PDF could not be opened"},{status:500,headers:cors});
 return Response.json({invoice_id:invoiceId,invoice_number:row.invoice_number,pdf_url:signed.signedUrl},{headers:cors});
});