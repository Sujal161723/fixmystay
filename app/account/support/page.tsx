import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createCustomerSupportTicket, replyToCustomerSupportTicket } from "@/app/actions/customer-support";

export default async function CustomerSupport({searchParams}:{searchParams:Promise<{error?:string;created?:string;replied?:string}>}) {
 const params=await searchParams;const supabase=await createClient();const {data:claims,error}=await supabase.auth.getClaims();const userId=claims?.claims?.sub;if(error||!userId)redirect("/login");
 const [{data:tickets},{data:bookings}]=await Promise.all([
  supabase.from("support_tickets").select("id,ticket_code,booking_id,category,subject,description,status,priority,created_at,updated_at").eq("customer_user_id",userId).order("created_at",{ascending:false}).limit(100),
  supabase.from("bookings").select("id,booking_code,hotel_id").eq("customer_user_id",userId).order("created_at",{ascending:false}).limit(50)
 ]);
 const ids=(tickets??[]).map(t=>t.id);const {data:messages}=ids.length?await supabase.from("support_ticket_messages").select("id,ticket_id,author_user_id,message_type,body,created_at").in("ticket_id",ids).in("message_type",["customer_reply","staff_reply"]).order("created_at",{ascending:true}):{data:[]};
 const statusText=(s:string)=>s.replace(/_/g," ");
 return <main className="auth-page"><section className="auth-card account-card">
  <p className="auth-kicker">FIXMYSTAY CUSTOMER CARE</p><h1>Booking help & support</h1><p>Raise a support request and follow replies from the FIXMYSTAY team.</p>
  <div className="partner-actions"><Link className="text-link" href="/account">← My account</Link><Link className="text-link" href="/account/bookings">My bookings</Link></div>
  {params.error&&<p className="auth-error">{params.error}</p>}{params.created&&<p className="auth-success">Support ticket created successfully.</p>}{params.replied&&<p className="auth-success">Your reply has been added.</p>}
  <section className="partner-panel"><div className="panel-heading"><h2>Create a support ticket</h2><p>For urgent check-in issues, contact the property directly as well.</p></div>
   <form action={createCustomerSupportTicket} className="partner-form">
    <label>Related booking (optional)<select name="booking_id" defaultValue=""><option value="">General question</option>{(bookings??[]).map(b=><option key={b.id} value={b.id}>{b.booking_code}</option>)}</select></label>
    <label>Category<select name="category"><option value="booking">Booking</option><option value="payment">Payment / refund</option><option value="cancellation">Cancellation</option><option value="property">Property issue</option><option value="account">Account</option><option value="general">General</option></select></label>
    <label>Subject<input name="subject" required minLength={5} maxLength={160} placeholder="Briefly describe the issue"/></label>
    <label>Details<textarea name="description" required minLength={10} maxLength={5000} rows={4} placeholder="Share the relevant details. Do not include passwords or card details."/></label>
    <button type="submit">Submit support request</button>
   </form>
  </section>
  <h2 className="account-section-title">Your support requests</h2>
  <div className="account-bookings">{(tickets??[]).map(t=><article className="account-booking" key={t.id}>
   <div><strong>{t.ticket_code} · {t.subject}</strong><span className={"booking-status booking-"+t.status}>{statusText(t.status)}</span></div>
   <p>{t.category.replace(/_/g," ")} · {t.priority} priority</p><p>{t.description}</p><small>Created {new Date(t.created_at).toLocaleString("en-IN")}</small>
   <div className="partner-list">{(messages??[]).filter(m=>m.ticket_id===t.id).map(m=><div className="partner-list-row" key={m.id}><strong>{m.author_user_id===userId?"Your reply":"FIXMYSTAY support"}</strong><p style={{whiteSpace:"pre-wrap"}}>{m.body}</p><small>{new Date(m.created_at).toLocaleString("en-IN")}</small></div>)}</div>
   {!["resolved","closed"].includes(t.status)&&<form action={replyToCustomerSupportTicket} className="partner-form"><input type="hidden" name="ticket_id" value={t.id}/><label>Your reply<textarea name="body" required minLength={2} maxLength={5000} rows={2} placeholder="Add information to this request"/></label><button type="submit">Send reply</button></form>}
  </article>)}{!tickets?.length&&<p className="empty-note">You have not raised a support request yet.</p>}</div>
 </section></main>;
}
