import type { Metadata } from "next";
import * as React from "react";
import { OrderDetailClient } from "@/components/account/order-detail-client";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = {
  title: "Order Details | ShopMate Commerce",
  description:
    "View order items, shipment timeline, status history, and cancellation options.",
};

interface AccountOrderDetailPageProps {
  params: Promise<{ orderNumber: string }>;
}

function OrderDetailSkeleton() {
  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
        <Skeleton className="h-3.5 w-48" />
        <Skeleton className="mt-4 h-8 w-44" />
        <div className="mt-3 flex gap-2">
          <Skeleton className="h-6 w-24 rounded-full" />
          <Skeleton className="h-6 w-24 rounded-full" />
          <Skeleton className="h-6 w-24 rounded-full" />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-8">
          <Skeleton className="h-72 rounded-xl" />
          <Skeleton className="h-56 rounded-xl" />
        </div>
        <div className="space-y-6 lg:col-span-4">
          <Skeleton className="h-40 rounded-xl" />
          <Skeleton className="h-32 rounded-xl" />
        </div>
      </div>
    </div>
  );
}

async function AccountOrderDetailContent({
  params,
}: {
  params: Promise<{ orderNumber: string }>;
}) {
  const { orderNumber } = await params;
  return <OrderDetailClient orderNumber={decodeURIComponent(orderNumber)} />;
}

export default function AccountOrderDetailPage({
  params,
}: AccountOrderDetailPageProps) {
  return (
    <React.Suspense fallback={<OrderDetailSkeleton />}>
      <AccountOrderDetailContent params={params} />
    </React.Suspense>
  );
}
