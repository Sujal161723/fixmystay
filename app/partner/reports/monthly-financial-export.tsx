"use client";

type Row={period_start:string;period_end:string;gross_booking_paise:number;commission_paise:number;tds_paise:number;refund_paise:number;adjustment_paise:number;net_payable_paise:number;status:string;utr_reference:string|null;paid_at:string|null};
export default function MonthlyFinancialExport({rows}:{rows:Row[]}) {
 const download=()=>{
  const header=["Period start","Period end","Gross bookings INR","Commission INR","TDS INR","Refunds INR","Adjustments INR","Net payable INR","Status","UTR","Paid at"];
  const data=rows.map(r=>[r.period_start,r.period_end,...[r.gross_booking_paise,r.commission_paise,r.tds_paise,r.refund_paise,r.adjustment_paise,r.net_payable_paise].map(v=>(Number(v??0)/100).toFixed(2)),r.status,r.utr_reference??"",r.paid_at??""]);
  const csv=[header,...data].map(row=>row.map(v=>'"'+String(v).replace(/"/g,'""')+'"').join(",")).join("\r\n");
  const url=URL.createObjectURL(new Blob(["\uFEFF"+csv],{type:"text/csv;charset=utf-8;"}));
  const a=document.createElement("a");a.href=url;a.download="fixmystay-monthly-settlement-report.csv";a.click();URL.revokeObjectURL(url);
 };
 return <button type="button" onClick={download} disabled={!rows.length} className="financial-export">Export CSV</button>;
}
