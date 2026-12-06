import type { Metadata } from "next";
import * as React from "react";
import {
  AdminShipmentsClient,
  AdminShipmentsSkeleton,
} from "@/components/admin/shipments-client";

export const metadata: Metadata = {
  title: "Shipments & Tracking | ShopMate Admin",
  description:
    "Dispatch shipments across hubs and simulate carrier tracking events.",
};

export default function AdminShipmentsPage() {
  return (
    <React.Suspense fallback={<AdminShipmentsSkeleton />}>
      <AdminShipmentsClient />
    </React.Suspense>
  );
}
