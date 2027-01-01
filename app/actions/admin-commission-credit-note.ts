"use server";
import {redirect} from "next/navigation";
import {revalidatePath} from "next/cache";
import {createClient} from "@/lib/supabase/server";
export async function issuePartnerCommissionCreditNote(fd:FormData){
 const reconciliationId=String(fd.get("reconciliation_id")??"");
 const reason=String(fd.get("reason")??"").trim();
 if(!/^[0-9a-f-]{36}$/i.test(reconciliationId)||reason.length<8)redirect("/admin/finance?error=Credit%20note%20requires%20a%20refund%20and%20reason");
 const supabase=await createClient();const {data:claims,error:authError}=await supabase.auth.getClaims();if(authError||!claims?.claims?.sub)redirect("/admin/login");
 const {data,error}=await supabase.rpc("admin_issue_partner_commission_credit_note",{p_reconciliation_id:reconciliationId,p_reason:reason});
 if(error||!data)redirect("/admin/finance?error="+encodeURIComponent(error?.message??"Credit note could not be issued"));
 revalidatePath("/admin/finance");revalidatePath("/partner/invoices");redirect("/admin/finance?creditNoteIssued=1");
}
