import type { Metadata } from "next";
import * as React from "react";
import {
  DashboardClient,
  DashboardSkeleton,
} from "@/components/admin/dashboard-client";

export const metadata: Metadata = {
  title: "Operations Dashboard | ShopMate Admin",
  description:
    "Live revenue metrics, order status distribution, low-stock alerts, and operational queues.",
};

export default function AdminDashboardPage() {
  return (
    <React.Suspense fallback={<DashboardSkeleton />}>
      <DashboardClient />
    </React.Suspense>
  );
}
