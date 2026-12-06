import type { Metadata } from "next";
import * as React from "react";
import {
  AdminOrdersListClient,
  AdminOrdersListSkeleton,
} from "@/components/admin/orders-list-client";

export const metadata: Metadata = {
  title: "Orders | ShopMate Admin",
  description:
    "Inspect customer orders, payment status, fulfillment progress, and shipment tracking.",
};

export default function AdminOrdersPage() {
  return (
    <React.Suspense fallback={<AdminOrdersListSkeleton />}>
      <AdminOrdersListClient />
    </React.Suspense>
  );
}
