import type { Metadata } from "next";
import * as React from "react";
import { ReturnDetailClient } from "@/components/account/return-detail-client";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = {
  title: "Return Details | ShopMate Commerce",
  description:
    "Inspect RMA status lifecycle, return shipping label, and simulated refund summary.",
};

interface AccountReturnDetailPageProps {
  params: Promise<{ rmaNumber: string }>;
}

function ReturnDetailSkeleton() {
  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
        <Skeleton className="h-3.5 w-48" />
        <Skeleton className="mt-4 h-8 w-44" />
        <div className="mt-3 flex gap-2">
          <Skeleton className="h-6 w-24 rounded-full" />
          <Skeleton className="h-6 w-28 rounded-full" />
        </div>
      </div>
      <Skeleton className="h-28 w-full rounded-xl" />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-8">
          <Skeleton className="h-64 rounded-xl" />
          <Skeleton className="h-48 rounded-xl" />
        </div>
        <div className="space-y-6 lg:col-span-4">
          <Skeleton className="h-44 rounded-xl" />
          <Skeleton className="h-40 rounded-xl" />
        </div>
      </div>
    </div>
  );
}

async function ReturnDetailContent({
  params,
}: {
  params: Promise<{ rmaNumber: string }>;
}) {
  const { rmaNumber } = await params;
  return <ReturnDetailClient rmaNumber={decodeURIComponent(rmaNumber)} />;
}

export default function AccountReturnDetailPage({
  params,
}: AccountReturnDetailPageProps) {
  return (
    <React.Suspense fallback={<ReturnDetailSkeleton />}>
      <ReturnDetailContent params={params} />
    </React.Suspense>
  );
}
