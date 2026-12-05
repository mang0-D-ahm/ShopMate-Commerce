import { ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { CartPageClient } from "@/components/storefront/cart-page-client";
import { mockApi } from "@/lib/api-mock";

export const metadata: Metadata = {
  title: "Shopping Cart | ShopMate Commerce",
  description: "Review your cart, estimate shipping, and proceed to checkout.",
};

export default async function CartPage() {
  const [shippingMethods, allProducts, brands, categories] = await Promise.all([
    mockApi.store.getShippingMethods(),
    mockApi.store.getProducts({ sort: "best_selling" }),
    mockApi.store.getBrands(),
    mockApi.store.getCategories(),
  ]);

  const brandNamesById = Object.fromEntries(
    brands.map((brand) => [brand.id, brand.name])
  );
  const categoryNamesById = Object.fromEntries(
    categories.map((category) => [category.id, category.name])
  );

  return (
    <div className="bg-zinc-50 pb-20">
      {/* Minimalist Top Breadcrumb */}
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
            <span className="text-zinc-900">Cart</span>
          </nav>
        </div>
      </div>

      <section className="mx-auto max-w-7xl px-4 pt-8 sm:px-6 lg:px-8 lg:pt-10">
        <CartPageClient
          shippingMethods={shippingMethods}
          allProducts={allProducts}
          brandNamesById={brandNamesById}
          categoryNamesById={categoryNamesById}
        />
      </section>
    </div>
  );
}
