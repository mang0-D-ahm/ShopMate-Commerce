import type { Metadata } from "next";
import * as React from "react";
import {
  ReportsClient,
  ReportsSkeleton,
} from "@/components/admin/reports-client";

export const metadata: Metadata = {
  title: "Reports & Analytics | ShopMate Admin",
  description:
    "Analyze revenue, warehouse inventory valuation, RMA trends, and carrier SLAs with CSV exports.",
};

export default function AdminReportsPage() {
  return (
    <React.Suspense fallback={<ReportsSkeleton />}>
      <ReportsClient />
    </React.Suspense>
  );
}
