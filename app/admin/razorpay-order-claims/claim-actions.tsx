"use client";

import { useState, useTransition } from "react";
import { recoverRazorpayOrderClaim } from "@/app/actions/admin-razorpay-order-claims";

export default function ClaimActions({ bookingId }: { bookingId: string }) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const run = (action: "inspect" | "release_if_absent") => {
    setResult(null);
    startTransition(async () => {
      const response = await recoverRazorpayOrderClaim(bookingId, action);
      setResult({ ok: response.ok, message: response.message });
    });
  };
  return <div className="claim-actions">
    <button className="admin-primary-link" type="button" disabled={pending} onClick={() => run("inspect")}>
      {pending ? "Checking Razorpay…" : "Verify with Razorpay"}
    </button>
    <button className="admin-secondary-button" type="button" disabled={pending} onClick={() => run("release_if_absent")}>
      Release only if still absent
    </button>
    {result && <p className={result.ok ? "claim-result claim-result-ok" : "claim-result claim-result-error"} role="status"}>{result.message}</p>}
  </div>;
}
