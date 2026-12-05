import { ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { FaqClient } from "@/components/storefront/faq-client";
import { mockApi } from "@/lib/api-mock";

export const metadata: Metadata = {
  title: "Frequently Asked Questions | ShopMate Commerce",
  description:
    "Answers to common questions about US shipping, orders, returns, and support.",
};

export default async function FaqPage() {
  const faqs = await mockApi.store.getFaqs();

  return (
    <div className="bg-zinc-50 pb-20">
      <div className="border-b border-zinc-200 bg-white">
        <div className="mx-auto max-w-4xl px-4 py-4 sm:px-6 lg:px-8">
          <nav
            aria-label="Breadcrumb"
            className="flex items-center gap-1.5 text-xs font-medium text-zinc-500"
          >
            <Link href="/" className="transition-colors hover:text-zinc-900">
              Home
            </Link>
            <ChevronRight className="size-3.5 text-zinc-400" />
            <span className="text-zinc-900">FAQ</span>
          </nav>
        </div>
      </div>

      <section className="mx-auto max-w-4xl px-4 pt-8 sm:px-6 lg:px-8 lg:pt-12">
        <div className="mb-8 space-y-2">
          <p className="text-xs font-semibold tracking-wide text-indigo-600 uppercase">
            Help Center
          </p>
          <h1 className="text-3xl font-semibold tracking-tight text-zinc-900 sm:text-4xl">
            Frequently Asked Questions
          </h1>
          <p className="text-sm text-zinc-600 sm:text-base">
            Quick answers on US fulfillment, tracking, 30-day returns, and
            simulated checkout.
          </p>
        </div>

        <FaqClient faqs={faqs} />
      </section>
    </div>
  );
}
