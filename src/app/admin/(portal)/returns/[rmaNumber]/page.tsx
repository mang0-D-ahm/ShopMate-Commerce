import type { Metadata } from "next";
import * as React from "react";
import {
  AdminReturnDetailClient,
  AdminReturnDetailSkeleton,
} from "@/components/admin/return-detail-client";

export const metadata: Metadata = {
  title: "Process Return / RMA | ShopMate Admin",
  description:
    "Approve RMAs, issue return shipping labels, inspect returned items, and settle simulated refunds.",
};

interface AdminReturnDetailPageProps {
  params: Promise<{ rmaNumber: string }>;
}

async function AdminReturnDetailContent({
  params,
}: {
  params: Promise<{ rmaNumber: string }>;
}) {
  const { rmaNumber } = await params;
  return (
    <AdminReturnDetailClient rmaNumber={decodeURIComponent(rmaNumber)} />
  );
}

export default function AdminReturnDetailPage({
  params,
}: AdminReturnDetailPageProps) {
  return (
    <React.Suspense fallback={<AdminReturnDetailSkeleton />}>
      <AdminReturnDetailContent params={params} />
    </React.Suspense>
  );
}
