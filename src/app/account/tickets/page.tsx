import type { Metadata } from "next";
import * as React from "react";
import {
  TicketsListClient,
  TicketsSkeleton,
} from "@/components/account/tickets-list-client";

export const metadata: Metadata = {
  title: "Support Tickets | ShopMate Commerce",
  description:
    "View support conversations, track replies, or open a new support ticket.",
};

export default function AccountTicketsPage() {
  return (
    <React.Suspense fallback={<TicketsSkeleton />}>
      <TicketsListClient />
    </React.Suspense>
  );
}
