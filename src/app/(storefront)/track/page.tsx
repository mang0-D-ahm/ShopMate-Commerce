import { ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import * as React from "react";
import {
  type SampleTrackOrder,
  TrackOrderClient,
  TrackOrderSkeleton,
} from "@/components/storefront/track-order-client";
import { mockApi } from "@/lib/api-mock";

export const metadata: Metadata = {
  title: "Track Order | ShopMate Commerce",
  description:
    "Track live US shipment status, carrier scans, and order lifecycle progress.",
};

export default async function TrackOrderPage() {
  const orders = await mockApi.admin.getOrders();

  const shippedSample = orders.find((o) => o.status === "shipped");
  const partialSample = orders.find((o) => o.status === "partially_shipped");
  const deliveredSample = orders.find((o) => o.status === "delivered");

  const sampleOrders: SampleTrackOrder[] = [
    shippedSample
      ? {
          orderNumber: shippedSample.orderNumber,
          email: shippedSample.customerEmail,
          status: shippedSample.status,
          label: "Shipped",
        }
      : null,
    partialSample
      ? {
          orderNumber: partialSample.orderNumber,
          email: partialSample.customerEmail,
          status: partialSample.status,
          label: "Partial Shipment",
        }
      : null,
    deliveredSample
      ? {
          orderNumber: deliveredSample.orderNumber,
          email: deliveredSample.customerEmail,
          status: deliveredSample.status,
          label: "Delivered",
        }
      : null,
  ].filter((item): item is SampleTrackOrder => item !== null);

  return (
    <div className="bg-zinc-50 pb-20">
      <div className="border-b border-zinc-200 bg-white">
        <div className="mx-auto max-w-7xl px-4 py-4 sm:px-6 lg:px-8">
          <nav
            aria-label="Breadcrumb"
            className="flex items-center gap-1.5 text-xs font-medium text-zinc-500"
          >
            <Link href="/" className="transition-colors hover:text-zinc-900">
              Home
            </Link>
            <ChevronRight className="size-3.5 text-zinc-400" />
            <span className="text-zinc-900">Track Order</span>
          </nav>
        </div>
      </div>

      <section className="mx-auto max-w-7xl px-4 pt-8 sm:px-6 lg:px-8 lg:pt-10">
        <div className="mx-auto mb-8 max-w-4xl space-y-1">
          <h1 className="text-3xl font-semibold tracking-tight text-zinc-900">
            Track Your Order
          </h1>
          <p className="text-sm text-zinc-600">
            Real-time order milestones and multi-carrier shipment updates across
            USPS, UPS, FedEx, and DHL.
          </p>
        </div>

        <React.Suspense fallback={<TrackOrderSkeleton />}>
          <TrackOrderClient sampleOrders={sampleOrders} />
        </React.Suspense>
      </section>
    </div>
  );
}
