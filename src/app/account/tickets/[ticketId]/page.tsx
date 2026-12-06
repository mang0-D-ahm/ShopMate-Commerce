import type { Metadata } from "next";
import * as React from "react";
import { TicketDetailClient } from "@/components/account/ticket-detail-client";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = {
  title: "Support Ticket Thread | ShopMate Commerce",
  description:
    "Review support replies, attached AI context, and reply to your support specialist.",
};

interface AccountTicketDetailPageProps {
  params: Promise<{ ticketId: string }>;
}

function TicketDetailSkeleton() {
  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
        <Skeleton className="h-3.5 w-44" />
        <Skeleton className="mt-4 h-7 w-72" />
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-8">
          <Skeleton className="h-28 rounded-xl" />
          <Skeleton className="h-80 rounded-xl" />
        </div>
        <div className="lg:col-span-4">
          <Skeleton className="h-64 rounded-xl" />
        </div>
      </div>
    </div>
  );
}

async function TicketDetailContent({
  params,
}: {
  params: Promise<{ ticketId: string }>;
}) {
  const { ticketId } = await params;
  return <TicketDetailClient ticketId={decodeURIComponent(ticketId)} />;
}

export default function AccountTicketDetailPage({
  params,
}: AccountTicketDetailPageProps) {
  return (
    <React.Suspense fallback={<TicketDetailSkeleton />}>
      <TicketDetailContent params={params} />
    </React.Suspense>
  );
}
