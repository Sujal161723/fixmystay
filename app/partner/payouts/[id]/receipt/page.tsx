import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import ReceiptActions from "../../receipt-actions";
import { generatePartnerCommissionInvoice } from "@/app/actions/partner-commission-invoice";

const money=(value:number|string|null)=>new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",minimumFractionDigits:2}).format(Number(value??0)/100);
const date=(value:string|null)=>value?new Date(value+"T00:00:00").toLocaleDateString("en-IN",{day:"2-digit",month:"long",year:"numeric"}):"—";

type Receipt = {
 payout_id:string;hotel_id:string;hotel_name:string;period_start:string;period_end:string;
 gross_booking_paise:number|string;commission_paise:number|string;tds_paise:number|string;
 refund_paise:number|string;adjustment_paise:number|string;net_payable_paise:number|string;
 payout_status:string;utr_reference:string|null;paid_at:string|null;created_at:string;
 transfer_provider:string|null;provider_payout_id:string|null;provider_status:string|null;
 transfer_status:string|null;transfer_utr:string|null;transfer_processed_at:string|null;settlement_invoice_number:string|null;
};
type Item={booking_id:string;booking_code:string|null;check_in:string|null;check_out:string|null;gross_paise:number|string;commission_paise:number|string;tds_paise:number|string;refund_paise:number|string};

export default async function PartnerPayoutReceipt({params}:{params:Promise<{id:string}>}) {
 const {id}=await params;
 if(!/^[0-9a-f-]{36}$/i.test(id)) notFound();
 const supabase=await createClient();
 const {data:claims,error:authError}=await supabase.auth.getClaims();
 if(authError||!claims?.claims?.sub) redirect("/partner/login");
 const {data,error}=await supabase.rpc("partner_get_own_payout_receipt",{p_payout_id:id});
 if(error) throw new Error("Unable to load payout receipt.");
 const receipt=(Array.isArray(data)?data[0]:data) as Receipt|undefined;
 if(!receipt) notFound();
 if(receipt.payout_status!=="paid") notFound();
 const {data:items,error:itemsError}=await supabase.rpc("partner_list_own_payout_items",{p_payout_ids:[id]});
 if(itemsError) throw new Error("Unable to load payout line items.");
 const lines=(items??[]) as Item[];
 const {data:invoiceData}=await supabase.from("hotel_payouts").select("settlement_invoice_number").eq("id",id).maybeSingle();
 const invoiceNumber=invoiceData?.settlement_invoice_number??"Reference pending";
 const {data:commissionInvoice}=await supabase.from("partner_commission_invoices").select("id,invoice_number").eq("payout_id",id).maybeSingle();
 const utr=receipt.utr_reference??receipt.transfer_utr;
 return <main className="partner-shell receipt-shell">
  <header className="partner-header"><Link className="brand" href="/">FIXMY<span>STAY</span></Link><div><span className="partner-chip">PAID SETTLEMENT</span><Link className="partner-signout" href="/partner/payouts">← Payout history</Link></div></header>
  <div className="partner-content">
   <div className="receipt-toolbar"><div><p className="auth-kicker">PARTNER SETTLEMENT ADVICE</p><h1>Settlement invoice</h1><p>Unique finance reference for a completed hotel payout.</p></div><div><ReceiptActions/>{commissionInvoice?<Link className="partner-signout" href={"/partner/invoices/"+commissionInvoice.id}>GST commission invoice · {commissionInvoice.invoice_number}</Link>:<form action={generatePartnerCommissionInvoice}><input type="hidden" name="payout_id" value={id}/><button type="submit">Generate GST commission invoice + PDF</button></form>}</div></div>
   <article className="receipt-paper">
    <div className="receipt-brand"><div><strong>FIXMY<span>STAY</span></strong><small>HOTEL PARTNER SETTLEMENT ADVICE · NOT A GST TAX INVOICE</small></div><div className="receipt-paid">PAID</div></div>
    <div className="receipt-rule"/>
    <div className="receipt-meta"><div><small>PROPERTY</small><strong>{receipt.hotel_name}</strong><small>SETTLEMENT PERIOD</small><strong>{date(receipt.period_start)} – {date(receipt.period_end)}</strong></div><div><small>SETTLEMENT INVOICE NUMBER</small><strong>{invoiceNumber}</strong><small>PAYOUT REFERENCE</small><strong>{receipt.payout_id.toUpperCase()}</strong><small>PAYMENT DATE</small><strong>{receipt.paid_at?new Date(receipt.paid_at).toLocaleString("en-IN"):"—"}</strong></div></div>
    <h2>Settlement summary</h2>
    <table className="receipt-table"><tbody>
     <tr><td>Gross booking amount</td><td>{money(receipt.gross_booking_paise)}</td></tr>
     <tr><td>FIXMYSTAY commission</td><td>− {money(receipt.commission_paise)}</td></tr>
     <tr><td>TDS deducted</td><td>− {money(receipt.tds_paise)}</td></tr>
     <tr><td>Refund deductions</td><td>− {money(receipt.refund_paise)}</td></tr>
     <tr><td>Adjustments</td><td>{money(receipt.adjustment_paise)}</td></tr>
     <tr className="receipt-total"><td>Net amount settled</td><td>{money(receipt.net_payable_paise)}</td></tr>
    </tbody></table>
    <div className="receipt-bank"><div><small>SETTLEMENT STATUS</small><strong>Paid / Processed</strong></div><div><small>UTR / BANK REFERENCE</small><strong>{utr??"Not provided"}</strong></div><div><small>PROVIDER PAYOUT ID</small><strong>{receipt.provider_payout_id??"—"}</strong></div></div>
    <h2>Booking-wise breakdown</h2>
    <table className="receipt-table receipt-items"><thead><tr><th>Booking</th><th>Stay dates</th><th>Gross</th><th>Commission</th><th>TDS</th><th>Refund</th></tr></thead><tbody>
     {lines.map(item=><tr key={item.booking_id}><td>{item.booking_code??item.booking_id.slice(0,8)}</td><td>{item.check_in?date(item.check_in):"—"} – {item.check_out?date(item.check_out):"—"}</td><td>{money(item.gross_paise)}</td><td>{money(item.commission_paise)}</td><td>{money(item.tds_paise)}</td><td>{money(item.refund_paise)}</td></tr>)}
     {!lines.length&&<tr><td colSpan={6}>No booking-level line items were recorded for this settlement.</td></tr>}
    </tbody></table>
    <p className="receipt-footnote">This settlement advice is generated from FIXMYSTAY&apos;s payout ledger and confirms the recorded settlement details. It is not a GST tax invoice for commission or services. The bank UTR is the primary reference for confirming credit with your bank.</p>
    <div className="receipt-signoff"><span>FIXMYSTAY · Finance & Settlements</span><span>Generated {new Date().toLocaleDateString("en-IN")}</span></div>
   </article>
  </div>
  <style jsx global>{`
   .receipt-shell .receipt-toolbar{display:flex;align-items:center;justify-content:space-between;gap:20px;margin:24px 0}
   .receipt-toolbar h1{margin:0 0 5px;font-size:30px}.receipt-toolbar p{margin:0;color:#74808c}
   .receipt-paper{max-width:1000px;margin:0 auto 50px;padding:42px;background:#fff;border:1px solid #e4e9ed;border-radius:12px;color:#17252d;box-shadow:0 8px 35px #17252d0b}
   .receipt-brand,.receipt-meta,.receipt-bank,.receipt-signoff{display:flex;justify-content:space-between;gap:24px}
   .receipt-brand strong{font-size:24px;letter-spacing:-1px}.receipt-brand strong span{color:#22966b}.receipt-brand small,.receipt-meta small,.receipt-bank small{display:block;color:#82909b;font-size:10px;letter-spacing:1px;margin:5px 0}
   .receipt-paid{align-self:start;border:1px solid #1b8c61;color:#1b8c61;border-radius:5px;padding:7px 18px;font-size:12px;font-weight:800}
   .receipt-rule{height:3px;background:#1b8c61;margin:20px 0 28px}
   .receipt-meta{padding-bottom:26px;border-bottom:1px solid #e9edf0}.receipt-meta strong,.receipt-bank strong{display:block;font-size:13px;margin-bottom:14px;overflow-wrap:anywhere}
   .receipt-paper h2{font-size:16px;margin:28px 0 12px}
   .receipt-table{width:100%;border-collapse:collapse;font-size:12px}.receipt-table td,.receipt-table th{padding:11px 9px;border-bottom:1px solid #edf0f2;text-align:left}.receipt-table td:last-child{text-align:right;font-variant-numeric:tabular-nums}
   .receipt-total td{font-weight:800;font-size:14px;background:#f1f8f4;border-bottom:2px solid #1b8c61}
   .receipt-bank{margin-top:24px;padding:18px;background:#f7f9fa;border-radius:8px}.receipt-items{font-size:10px}.receipt-items th{background:#f5f7f8;color:#687681}.receipt-items td{vertical-align:top}
   .receipt-footnote{font-size:10px;line-height:1.6;color:#74808c;margin-top:30px}.receipt-signoff{font-size:10px;color:#89949d;border-top:1px solid #e9edf0;padding-top:16px;margin-top:20px}
   @media(max-width:700px){.receipt-paper{padding:20px;overflow-x:auto}.receipt-meta,.receipt-bank{flex-direction:column;gap:4px}.receipt-toolbar{align-items:flex-start!important;flex-direction:column}.receipt-items{min-width:680px}}
   @media print{body{background:#fff!important}.partner-header,.receipt-toolbar,.receipt-shell .partner-content> a{display:none!important}.partner-shell,.partner-content{background:#fff!important;padding:0!important;margin:0!important}.receipt-paper{box-shadow:none;border:0;border-radius:0;margin:0;max-width:none;padding:12mm}.receipt-items{font-size:9px}.receipt-paper h2{break-after:avoid}.receipt-table tr{break-inside:avoid}@page{size:A4;margin:8mm}}
  `}</style>
 </main>;
}
