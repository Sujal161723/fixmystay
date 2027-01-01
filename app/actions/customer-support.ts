"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export async function createCustomerSupportTicket(formData: FormData) {
 const subject=String(formData.get("subject")??"").trim();
 const description=String(formData.get("description")??"").trim();
 const category=String(formData.get("category")??"general").trim();
 const bookingId=String(formData.get("booking_id")??"").trim();
 if(subject.length<5||subject.length>160||description.length<10||description.length>5000||!["booking","payment","cancellation","property","account","general"].includes(category)) redirect("/account/support?error=Please%20enter%20valid%20ticket%20details");
 const supabase=await createClient();const {data:claims,error}=await supabase.auth.getClaims();const userId=claims?.claims?.sub;if(error||!userId)redirect("/login");
 let hotelId:string|null=null;
 if(bookingId){const {data:booking}=await supabase.from("bookings").select("id,hotel_id").eq("id",bookingId).eq("customer_user_id",userId).maybeSingle();if(!booking)redirect("/account/support?error=Selected%20booking%20was%20not%20found");hotelId=booking.hotel_id;}
 const ticketCode="FMS-"+Date.now().toString(36).toUpperCase()+"-"+Math.random().toString(36).slice(2,6).toUpperCase();
 const {error:insertError}=await supabase.from("support_tickets").insert({ticket_code:ticketCode,customer_user_id:userId,hotel_id:hotelId,booking_id:bookingId||null,category,subject,description});
 if(insertError)redirect("/account/support?error=Could%20not%20create%20ticket.%20Please%20try%20again");
 revalidatePath("/account/support");redirect("/account/support?created=1");
}

export async function replyToCustomerSupportTicket(formData: FormData) {
 const ticketId=String(formData.get("ticket_id")??"").trim();const body=String(formData.get("body")??"").trim();
 if(!/^[0-9a-f-]{36}$/i.test(ticketId)||body.length<2||body.length>5000)redirect("/account/support?error=Enter%20a%20valid%20reply");
 const supabase=await createClient();const {data:claims,error}=await supabase.auth.getClaims();const userId=claims?.claims?.sub;if(error||!userId)redirect("/login");
 const {data:ticket}=await supabase.from("support_tickets").select("id,status").eq("id",ticketId).eq("customer_user_id",userId).maybeSingle();
 if(!ticket)redirect("/account/support?error=Ticket%20not%20found");
 if(["resolved","closed"].includes(ticket.status))redirect("/account/support?error=This%20ticket%20is%20closed.%20Create%20a%20new%20ticket%20for%20further%20help");
 const {error:insertError}=await supabase.from("support_ticket_messages").insert({ticket_id:ticketId,author_user_id:userId,message_type:"customer_reply",body});
 if(insertError)redirect("/account/support?error=Reply%20could%20not%20be%20saved");
 revalidatePath("/account/support");redirect("/account/support?replied=1");
}
