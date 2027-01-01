"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { createBrowserClient } from "@supabase/ssr";

const TABLES = ["hotels", "hotel_photos", "room_categories", "rooms", "rate_plans", "bookings", "booking_events", "booking_cancellation_requests", "support_tickets", "support_ticket_messages", "hotel_payouts", "partner_commission_invoices", "partner_commission_credit_notes"] as const;

export function RealtimeRefresh() {
  const router = useRouter();

  useEffect(() => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if (!url || !key) return;

    const supabase = createBrowserClient(url, key);
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    const channel = supabase.channel("fixmystay-live-data");

    for (const table of TABLES) {
      channel.on(
        "postgres_changes",
        { event: "*", schema: "public", table },
        () => {
          if (refreshTimer) clearTimeout(refreshTimer);
          refreshTimer = setTimeout(() => router.refresh(), 250);
        },
      );
    }

    channel.subscribe();

    return () => {
      if (refreshTimer) clearTimeout(refreshTimer);
      void supabase.removeChannel(channel);
    };
  }, [router]);

  return null;
}
