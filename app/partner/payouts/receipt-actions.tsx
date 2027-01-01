"use client";

export default function ReceiptActions() {
  return <div className="receipt-actions">
    <button type="button" onClick={() => window.print()}>Download / Print PDF</button>
    <style jsx>{`
      .receipt-actions{display:flex;gap:10px;margin:20px 0}
      .receipt-actions button{border:0;border-radius:7px;padding:11px 16px;background:#173f35;color:white;font-weight:700;cursor:pointer}
      @media print{.receipt-actions{display:none!important}}
    `}</style>
  </div>;
}
