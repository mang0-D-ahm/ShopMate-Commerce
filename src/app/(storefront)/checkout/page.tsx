import { ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { CheckoutClient } from "@/components/storefront/checkout-client";
import { mockApi } from "@/lib/api-mock";

export const metadata: Metadata = {
  title: "Checkout | ShopMate Commerce",
  description:
    "Enter US shipping details, choose delivery speed, and place your simulated order.",
};

export default async function CheckoutPage() {
  const shippingMethods = await mockApi.store.getShippingMethods();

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
            <span className="text-zinc-900">Checkout</span>
          </nav>
        </div>
      </div>

      <section className="mx-auto max-w-7xl px-4 pt-8 sm:px-6 lg:px-8 lg:pt-10">
        <div className="mb-8 space-y-1">
          <h1 className="text-3xl font-semibold tracking-tight text-zinc-900">
            Checkout
          </h1>
          <p className="text-sm text-zinc-600">
            Complete your US shipping address and simulated payment selection.
          </p>
        </div>

        <CheckoutClient shippingMethods={shippingMethods} />
      </section>
    </div>
  );
}
