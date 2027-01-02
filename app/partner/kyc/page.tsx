import { PartnerWorkspaceShell } from "@/components/partner/partner-workspace-shell";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { uploadHotelKycDocument, submitPropertyForReview } from "@/app/actions/partner-kyc";

export default async function PartnerKyc({searchParams}:{searchParams:Promise<{error?:string;uploaded?:string;submitted?:string}>}) {
 const params=await searchParams;const supabase=await createClient();const {data:claims,error}=await supabase.auth.getClaims();const userId=claims?.claims?.sub;if(error||!userId)redirect("/partner/login");
 const {data:owned,error:ownedError}=await supabase.from("hotels").select("id,name,city,status,verified_at").eq("owner_user_id",userId).order("created_at",{ascending:false}).limit(2);
 if(ownedError)redirect("/partner/dashboard?error=Property%20ownership%20could%20not%20be%20verified");
 if((owned??[]).length>1)redirect("/partner/dashboard?error=Multiple%20properties%20found.%20Contact%20support%20to%20select%20the%20correct%20property");
 let hotel: {id:string;name:string;city:string;status:string;verified_at:string|null} | null = owned?.[0] ?? null;
 if(!hotel){
  const {data:roles,error:roleError}=await supabase.from("user_roles").select("hotel_id").eq("user_id",userId).eq("role","hotel_owner").limit(2);
  if(roleError)redirect("/partner/dashboard?error=Hotel%20owner%20access%20could%20not%20be%20verified");
  if((roles??[]).length>1)redirect("/partner/dashboard?error=Multiple%20property%20assignments%20found.%20Contact%20support");
  if(roles?.[0]?.hotel_id){
   const {data,error:hotelError}=await supabase.from("hotels").select("id,name,city,status,verified_at").eq("id",roles[0].hotel_id).maybeSingle();
   if(hotelError)redirect("/partner/dashboard?error=Assigned%20property%20could%20not%20be%20verified");
   hotel=data;
  }
 }
 if(!hotel)redirect("/partner/apply");
 const {data:docs,error:docsError}=await supabase.from("hotel_kyc_documents").select("id,document_type,document_label,verification_status,review_note,created_at,storage_path").eq("hotel_id",hotel.id).order("created_at",{ascending:false}).order("id",{ascending:false}).limit(100);
 const orderedDocs=docs??[];
 const latestDocIds=new Set<string>();
 const seenTypes=new Set<string>();
 for(const doc of orderedDocs){if(!seenTypes.has(doc.document_type)){seenTypes.add(doc.document_type);latestDocIds.add(doc.id);}}
 const rows=await Promise.all(orderedDocs.map(async d=>{
  if(!latestDocIds.has(d.id))return {...d,url:null};
  const {data}=await supabase.storage.from("hotel-kyc").createSignedUrl(d.storage_path,300);
  return {...d,url:data?.signedUrl??null};
 }));
 const requiredTypes=["business_registration","owner_identity","address_proof"];
 const latestByType=new Map<string,typeof rows[number]>();
 for(const row of rows){if(!latestByType.has(row.document_type))latestByType.set(row.document_type,row);}
 const verifiedRequired=requiredTypes.filter(type=>latestByType.get(type)?.verification_status==="approved").length;
 const canSubmitForReview=verifiedRequired===3 && hotel.status!=="approved";
 const pendingCount=rows.filter(row=>row.verification_status==="pending").length;
 const rejectedCount=rows.filter(row=>row.verification_status==="rejected").length;
 const labels:Record<string,string>={business_registration:"Business registration",owner_identity:"Owner identity proof",address_proof:"Property address proof",tax_document:"Tax document",cancelled_cheque:"Bank proof · cancelled cheque",other:"Other supporting document"};
 return <PartnerWorkspaceShell active="/partner/kyc" hotelName={hotel?.name ?? hotel?.name ?? "Your property"} hotelStatus={hotel?.status}><div className="partner-heading"><div><p className="auth-kicker">PROPERTY COMPLIANCE</p><h1>KYC documents</h1><p>{hotel.name} · {hotel.city}</p></div></div><p>Upload clear, genuine business and ownership documents. For payout setup, you may also submit a cancelled cheque or bank proof. Files remain private and are visible only to authorised reviewers and your property owner account.</p>{params.error&&<p className="auth-error">{params.error}</p>}{params.uploaded&&<p className="auth-success">Document uploaded and submitted for review.</p>}{params.submitted&&<p className="auth-success">Property application submitted. Admin will review the property and its KYC documents.</p>}
 <section className="partner-panel"><div className="panel-heading"><h2>Property activation status</h2><p>Document approval and property activation are separate checks. Your property is not published until the admin completes the full listing review.</p></div><div className="partner-list-row"><div><strong>Current property status</strong><small>{hotel.verified_at ? "Verification recorded: "+new Date(hotel.verified_at).toLocaleDateString("en-IN") : "Awaiting final property approval"}</small></div><span className="status-pill">{hotel.status?.replace(/_/g," ")??"not available"}</span></div></section>
 <section className="partner-metrics"><article><strong>{verifiedRequired}/3</strong><span>Required document types approved</span></article><article><strong>{pendingCount}</strong><span>Pending review</span></article><article><strong>{rejectedCount}</strong><span>Rejected documents</span></article></section>
 <section className="partner-panel"><div className="panel-heading"><h2>Required document checklist</h2><p>Business registration, owner identity and property address proof are the core verification documents. Upload a replacement if a document is rejected.</p></div><div className="partner-list">{requiredTypes.map(type=>{const row=latestByType.get(type);return <article className="partner-list-row" key={type}><div><strong>{labels[type]}</strong><small>{row?new Date(row.created_at).toLocaleDateString("en-IN"):"Not submitted"}</small></div><span className="status-pill">{row?.verification_status??"missing"}</span></article>})}</div></section>
 <section className="partner-panel"><div className="panel-heading"><h2>Submit a document</h2><p>PDF, JPG, PNG or WebP · Maximum 10 MB per file. Bank proof is optional and reviewed separately for payout readiness.</p></div><form action={uploadHotelKycDocument} className="partner-form" encType="multipart/form-data"><label>Document type<select name="document_type" required defaultValue=""><option value="" disabled>Select document type</option><option value="business_registration">Business registration</option><option value="owner_identity">Owner identity proof</option><option value="address_proof">Property address proof</option><option value="tax_document">Tax document</option><option value="cancelled_cheque">Bank proof · cancelled cheque</option><option value="other">Other supporting document</option></select></label><label>Document label (optional)<input name="document_label" maxLength={120} placeholder="e.g. GST certificate"/></label><label>Choose file<input type="file" name="document" accept=".pdf,image/jpeg,image/png,image/webp" required/></label><button type="submit">Upload for verification</button></form></section>
 <section className="partner-panel"><div className="panel-heading"><h2>Submit property for admin review</h2><p>Submit once the property profile is complete and the latest version of all three required KYC document types is approved by admin. Rejected or pending replacements must be resolved first.</p></div><form action={submitPropertyForReview} className="partner-form"><button type="submit" disabled={!canSubmitForReview}>Submit property for review</button></form><p className="partner-footnote">The button unlocks only after all three latest required KYC documents are approved. Submission moves the property to Pending review; it does not approve or publish the listing. Admin approval and inventory readiness checks remain mandatory.</p></section>
 <section className="partner-panel"><div className="panel-heading"><h2>Submission history</h2><p>Latest 100 uploads and admin decisions appear here.</p></div>{docsError&&<p className="auth-error">{docsError.message}</p>}<div className="partner-list">{rows.map(d=><article className="partner-list-row" key={d.id}><div><strong>{d.document_label||labels[d.document_type]||d.document_type}</strong><small>{new Date(d.created_at).toLocaleString("en-IN")}</small>{d.review_note&&<p className={d.verification_status==="rejected"?"auth-error":"empty-note"}>Admin feedback: {d.review_note}</p>}{d.verification_status==="rejected"&&<p className="empty-note">Please upload a corrected replacement document for this requirement.</p>}{d.url&&<a className="text-link" href={d.url} target="_blank" rel="noreferrer">Open submitted document</a>}{!d.url&&<small>Older replaced upload · private link not generated.</small>}</div><span className="status-pill">{d.verification_status.replace(/_/g," ")}</span></article>)}{!rows.length&&<p className="empty-note">No KYC documents submitted yet.</p>}</div></section></PartnerWorkspaceShell>;;
}
