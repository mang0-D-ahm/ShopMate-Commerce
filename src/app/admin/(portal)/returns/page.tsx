import type { Metadata } from "next";
import * as React from "react";
import {
  AdminReturnsListClient,
  AdminReturnsListSkeleton,
} from "@/components/admin/returns-list-client";

export const metadata: Metadata = {
  title: "Returns & RMA Queue | ShopMate Admin",
  description:
    "Approve RMAs, log warehouse inspections, restock resellable items, and mark simulated refunds.",
};

export default function AdminReturnsPage() {
  return (
    <React.Suspense fallback={<AdminReturnsListSkeleton />}>
      <AdminReturnsListClient />
    </React.Suspense>
  );
}
