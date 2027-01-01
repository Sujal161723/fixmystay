"use server";
import {redirect} from "next/navigation";
import {createClient} from "@/lib/supabase/server";
export async function generatePartnerCreditNotePdf(fd:FormData){
 const id=String(fd.get("credit_note_id")??"");
 if(!/^[0-9a-f-]{36}$/i.test(id))redirect("/partner/payouts?error=Invalid%20credit%20note");
 const supabase=await createClient();const {data:claims,error:authError}=await supabase.auth.getClaims();if(authError||!claims?.claims?.sub)redirect("/partner/login");
 const {data,error}=await supabase.functions.invoke("partner-commission-credit-note",{body:{credit_note_id:id}});
 if(error||!data?.pdf_url)redirect("/partner/payouts?error="+encodeURIComponent(error?.message??data?.error??"Credit note PDF unavailable"));
 redirect("/partner/credit-notes/"+id);
}
