import * as React from "react";
import {
  CatalogExplorer,
  CatalogExplorerSkeleton,
} from "@/components/storefront/catalog-explorer";
import { SearchHeader } from "@/components/storefront/search-header";
import { Skeleton } from "@/components/ui/skeleton";
import { mockApi } from "@/lib/api-mock";

function SearchPageFallback() {
  return (
    <div className="bg-zinc-50 pb-16">
      <section className="border-b border-zinc-200 bg-white py-8 sm:py-10">
        <div className="mx-auto max-w-7xl space-y-4 px-4 sm:px-6 lg:px-8">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-9 w-72" />
          <Skeleton className="h-11 max-w-2xl rounded-lg" />
        </div>
      </section>
      <section className="mx-auto max-w-7xl px-4 pt-8 sm:px-6 lg:px-8">
        <CatalogExplorerSkeleton />
      </section>
    </div>
  );
}

export default async function SearchPage() {
  const [categories, brands, allProducts] = await Promise.all([
    mockApi.store.getCategories(),
    mockApi.store.getBrands(),
    mockApi.store.getProducts({ sort: "featured" }),
  ]);

  const brandProductCounts: Record<string, number> = {};
  for (const product of allProducts) {
    brandProductCounts[product.brandId] =
      (brandProductCounts[product.brandId] ?? 0) + 1;
  }

  return (
    <div className="bg-zinc-50 pb-16">
      <React.Suspense fallback={<SearchPageFallback />}>
        <SearchHeader />
        <section className="mx-auto max-w-7xl px-4 pt-8 sm:px-6 lg:px-8">
          <CatalogExplorer
            mode="search"
            categories={categories}
            brands={brands}
            brandProductCounts={brandProductCounts}
            initialProducts={allProducts}
          />
        </section>
      </React.Suspense>
    </div>
  );
}
