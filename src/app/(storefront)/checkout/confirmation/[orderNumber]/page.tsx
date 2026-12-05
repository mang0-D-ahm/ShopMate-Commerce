import { ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import * as React from "react";
import { OrderConfirmationClient } from "@/components/storefront/order-confirmation-client";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = {
  title: "Order Confirmation | ShopMate Commerce",
  description: "Review your placed order confirmation and tracking link.",
};

interface OrderConfirmationPageProps {
  params: Promise<{ orderNumber: string }>;
}

function ConfirmationSkeleton() {
  return (
    <div className="mx-auto max-w-3xl rounded-xl border border-zinc-200 bg-white p-8 shadow-sm">
      <div className="flex flex-col items-center space-y-3">
        <Skeleton className="size-14 rounded-full" />
        <Skeleton className="h-8 w-80" />
        <Skeleton className="h-4 w-56" />
        <Skeleton className="h-9 w-36 rounded-lg" />
      </div>
      <div className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Skeleton className="h-16 rounded-lg" />
        <Skeleton className="h-16 rounded-lg" />
        <Skeleton className="h-16 rounded-lg" />
      </div>
      <div className="mt-6 space-y-3">
        <Skeleton className="h-24 rounded-lg" />
        <Skeleton className="h-32 rounded-lg" />
      </div>
    </div>
  );
}

async function ConfirmationContent({
  params,
}: {
  params: Promise<{ orderNumber: string }>;
}) {
  const { orderNumber } = await params;
  return (
    <OrderConfirmationClient orderNumber={decodeURIComponent(orderNumber)} />
  );
}

export default function OrderConfirmationPage({
  params,
}: OrderConfirmationPageProps) {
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
            <Link href="/cart" className="transition-colors hover:text-zinc-900">
              Cart
            </Link>
            <ChevronRight className="size-3.5 text-zinc-400" />
            <span className="text-zinc-900">Confirmation</span>
          </nav>
        </div>
      </div>

      <section className="mx-auto max-w-7xl px-4 pt-8 sm:px-6 lg:px-8 lg:pt-12">
        <React.Suspense fallback={<ConfirmationSkeleton />}>
          <ConfirmationContent params={params} />
        </React.Suspense>
      </section>
    </div>
  );
}
