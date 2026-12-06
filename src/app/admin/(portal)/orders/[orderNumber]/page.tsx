import type { Metadata } from "next";
import * as React from "react";
import {
  AdminOrderDetailClient,
  AdminOrderDetailSkeleton,
} from "@/components/admin/order-detail-client";

export const metadata: Metadata = {
  title: "Order Operations | ShopMate Admin",
  description:
    "Transition order lifecycle status, update simulated payment records, create partial shipments, and record staff notes.",
};

interface AdminOrderDetailPageProps {
  params: Promise<{ orderNumber: string }>;
}

async function AdminOrderDetailContent({
  params,
}: {
  params: Promise<{ orderNumber: string }>;
}) {
  const { orderNumber } = await params;
  return (
    <AdminOrderDetailClient orderNumber={decodeURIComponent(orderNumber)} />
  );
}

export default function AdminOrderDetailPage({
  params,
}: AdminOrderDetailPageProps) {
  return (
    <React.Suspense fallback={<AdminOrderDetailSkeleton />}>
      <AdminOrderDetailContent params={params} />
    </React.Suspense>
  );
}
