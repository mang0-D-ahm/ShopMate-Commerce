import type { Metadata } from "next";
import * as React from "react";
import {
  AdminTicketsInboxClient,
  AdminTicketsSkeleton,
} from "@/components/admin/tickets-inbox-client";

export const metadata: Metadata = {
  title: "Support Inbox | ShopMate Admin",
  description:
    "Manage customer support conversations, AI concierge escalations, and agent assignments.",
};

export default function AdminTicketsPage() {
  return (
    <React.Suspense fallback={<AdminTicketsSkeleton />}>
      <AdminTicketsInboxClient />
    </React.Suspense>
  );
}
