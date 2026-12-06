import type { Metadata } from "next";
import * as React from "react";
import {
  InventoryClient,
  InventorySkeleton,
} from "@/components/admin/inventory-client";

export const metadata: Metadata = {
  title: "Inventory Management | ShopMate Admin",
  description:
    "Manage multi-warehouse stock levels, reorder thresholds, stock transfers, and the append-only movement ledger.",
};

export default function AdminInventoryPage() {
  return (
    <React.Suspense fallback={<InventorySkeleton />}>
      <InventoryClient />
    </React.Suspense>
  );
}
