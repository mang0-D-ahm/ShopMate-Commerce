import type { Metadata } from "next";
import * as React from "react";
import {
  AdminTicketDetailClient,
  AdminTicketDetailSkeleton,
} from "@/components/admin/ticket-detail-client";

export const metadata: Metadata = {
  title: "Support Ticket Thread | ShopMate Admin",
  description:
    "Reply to customers, leave internal notes, assign support agents, and update ticket status.",
};

interface AdminTicketDetailPageProps {
  params: Promise<{ ticketId: string }>;
}

async function AdminTicketDetailContent({
  params,
}: {
  params: Promise<{ ticketId: string }>;
}) {
  const { ticketId } = await params;
  return <AdminTicketDetailClient ticketId={decodeURIComponent(ticketId)} />;
}

export default function AdminTicketDetailPage({
  params,
}: AdminTicketDetailPageProps) {
  return (
    <React.Suspense fallback={<AdminTicketDetailSkeleton />}>
      <AdminTicketDetailContent params={params} />
    </React.Suspense>
  );
}
