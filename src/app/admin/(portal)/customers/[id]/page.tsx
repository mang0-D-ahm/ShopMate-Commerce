import type { Metadata } from "next";
import * as React from "react";
import {
  CustomerDetailClient,
  CustomerDetailSkeleton,
} from "@/components/admin/customer-detail-client";

export const metadata: Metadata = {
  title: "Customer 360 | ShopMate Admin",
  description:
    "Inspect customer orders, returns, support threads, addresses, and account status.",
};

interface AdminCustomerDetailPageProps {
  params: Promise<{ id: string }>;
}

async function AdminCustomerDetailContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <CustomerDetailClient customerId={decodeURIComponent(id)} />;
}

export default function AdminCustomerDetailPage({
  params,
}: AdminCustomerDetailPageProps) {
  return (
    <React.Suspense fallback={<CustomerDetailSkeleton />}>
      <AdminCustomerDetailContent params={params} />
    </React.Suspense>
  );
}
