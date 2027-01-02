"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { createBrowserClient } from "@supabase/ssr";

const ADMIN_TABLES = [
  "hotels", "hotel_photos", "room_categories", "rooms", "rate_plans",
  "bookings", "booking_events", "booking_cancellation_requests",
  "support_tickets", "support_ticket_messages", "hotel_payouts",
  "partner_commission_invoices", "partner_commission_credit_notes",
] as const;

const PARTNER_TABLES = [
  "hotels", "hotel_photos", "room_categories", "rooms", "rate_plans",
  "bookings", "booking_events", "booking_cancellation_requests",
  "hotel_payouts", "partner_commission_invoices", "partner_commission_credit_notes",
] as const;

export function RealtimeRefresh() {
  const router = useRouter();
  const pathname = usePathname();
  const portal = pathname.startsWith("/admin") ? "admin" : pathname.startsWith("/partner") ? "partner" : "public";

  useEffect(() => {
    // Public customer browsing does not need a permanent subscription to every
    // operational table. Keep live refreshes inside the authenticated workspaces.
    const isAdmin = portal === "admin";
    const isPartner = portal === "partner";
    if (!isAdmin && !isPartner) return;

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if (!url || !key) return;

    const supabase = createBrowserClient(url, key);
    const tables = isAdmin ? ADMIN_TABLES : PARTNER_TABLES;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    const channel = supabase.channel(isAdmin ? "fixmystay-admin-live-data" : "fixmystay-partner-live-data");

    for (const table of tables) {
      channel.on(
        "postgres_changes",
        { event: "*", schema: "public", table },
        () => {
          if (refreshTimer) clearTimeout(refreshTimer);
          refreshTimer = setTimeout(() => router.refresh(), 500);
        },
      );
    }

    channel.subscribe();

    return () => {
      if (refreshTimer) clearTimeout(refreshTimer);
      void supabase.removeChannel(channel);
    };
  }, [portal, router]);

  return null;
}
