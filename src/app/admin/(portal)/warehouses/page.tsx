import type { Metadata } from "next";
import * as React from "react";
import {
  WarehousesClient,
  WarehousesSkeleton,
} from "@/components/admin/warehouses-client";

export const metadata: Metadata = {
  title: "Warehouses | ShopMate Admin",
  description:
    "Manage ShopMate US fulfillment hubs, primary routing status, and per-warehouse inventory health.",
};

export default function AdminWarehousesPage() {
  return (
    <React.Suspense fallback={<WarehousesSkeleton />}>
      <WarehousesClient />
    </React.Suspense>
  );
}
