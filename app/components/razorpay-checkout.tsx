"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createBrowserClient } from "@supabase/ssr";

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
  }
}

export function RazorpayCheckout({ bookingId }: { bookingId: string }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const router = useRouter();

  async function pay() {
    setBusy(true);
    setMessage("");
    try {
      const supabase = createBrowserClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
      );
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) throw new Error("Please sign in again to continue.");

      const response = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/razorpay-payments`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ booking_id: bookingId }),
      });
      const order = await response.json();
      if (!response.ok) throw new Error(order.error ?? "Unable to start payment.");

      if (!window.Razorpay) {
        await new Promise<void>((resolve, reject) => {
          const script = document.createElement("script");
          script.src = "https://checkout.razorpay.com/v1/checkout.js";
          script.onload = () => resolve();
          script.onerror = () => reject(new Error("Could not load secure payment checkout."));
          document.body.appendChild(script);
        });
      }
      if (!window.Razorpay) throw new Error("Payment checkout is unavailable.");

      const checkout = new window.Razorpay({
        key: order.key_id,
        order_id: order.order_id,
        amount: order.amount,
        currency: order.currency,
        name: "FIXMYSTAY",
        description: `Booking ${order.booking_code}`,
        prefill: order.customer,
        theme: { color: "#244d3b" },
        modal: { ondismiss: () => setBusy(false) },
        handler: async (result: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => {
          try {
            const verifyResponse = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/razorpay-payments/verify`, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
                Authorization: `Bearer ${session.access_token}`,
              },
              body: JSON.stringify(result),
            });
            const verification = await verifyResponse.json();
            if (!verifyResponse.ok || !verification.verified) throw new Error(verification.error ?? "Payment is not yet verified. Your booking is not confirmed.");
            setMessage(verification.booking_payment_status === "captured" ? "Payment verified. Your booking is confirmed." : "Payment received after the hold expired. Refund reconciliation is required.");
          } catch (error) {
            setMessage(error instanceof Error ? error.message : "Payment verification is pending. Do not assume the booking is confirmed.");
          } finally {
            setBusy(false);
            router.refresh();
          }
        },
      });
      checkout.open();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Payment could not be started.");
      setBusy(false);
    }
  }

  return (
    <div className="payment-action">
      <button type="button" onClick={pay} disabled={busy}>{busy ? "Preparing secure checkout…" : "Pay securely with Razorpay"}</button>
      {message && <p role="status">{message}</p>}
      <small>Use Razorpay Test Mode until merchant verification is complete. A checkout success screen alone does not confirm this booking.</small>
    </div>
  );
}
