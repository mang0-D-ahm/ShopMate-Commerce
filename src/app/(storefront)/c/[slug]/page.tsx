import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import * as React from "react";
import {
  CatalogExplorer,
  CatalogExplorerSkeleton,
} from "@/components/storefront/catalog-explorer";
import { Skeleton } from "@/components/ui/skeleton";
import { mockApi } from "@/lib/api-mock";

interface CategoryPageProps {
  params: Promise<{ slug: string }>;
}

export async function generateStaticParams() {
  const categories = await mockApi.store.getCategories();
  return categories.map((category) => ({ slug: category.slug }));
}

function CategorySkeleton() {
  return (
    <div className="bg-zinc-50 pb-16">
      <section className="border-b border-zinc-200 bg-white py-8 sm:py-10">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-2">
            <Skeleton className="h-3.5 w-10" />
            <Skeleton className="h-3.5 w-24" />
          </div>
          <div className="mt-4 max-w-2xl space-y-2.5">
            <Skeleton className="h-9 w-56" />
            <Skeleton className="h-4 w-full max-w-lg" />
          </div>
          <div className="mt-6 flex flex-wrap gap-2">
            <Skeleton className="h-7 w-28 rounded-full" />
            <Skeleton className="h-7 w-32 rounded-full" />
            <Skeleton className="h-7 w-24 rounded-full" />
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 pt-8 sm:px-6 lg:px-8">
        <CatalogExplorerSkeleton />
      </section>
    </div>
  );
}

async function CategoryContent({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;

  const [categoryData, allCategories, brands, baseProducts] = await Promise.all([
    mockApi.store.getCategoryBySlug(slug),
    mockApi.store.getCategories(),
    mockApi.store.getBrands(),
    mockApi.store.getProducts({ categorySlug: slug }),
  ]);

  if (!categoryData) {
    notFound();
  }

  const { category, parentCategory, subcategories } = categoryData;

  const brandProductCounts: Record<string, number> = {};
  for (const product of baseProducts) {
    brandProductCounts[product.brandId] =
      (brandProductCounts[product.brandId] ?? 0) + 1;
  }

  return (
    <div className="bg-zinc-50 pb-16">
      {/* Category Header & Breadcrumb */}
      <section className="border-b border-zinc-200 bg-white py-8 sm:py-10">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <nav
            aria-label="Breadcrumb"
            className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-zinc-500"
          >
            <Link href="/" className="transition-colors hover:text-zinc-900">
              Home
            </Link>
            {parentCategory ? (
              <>
                <ChevronRight className="size-3.5 text-zinc-400" />
                <Link
                  href={`/c/${parentCategory.slug}`}
                  className="transition-colors hover:text-zinc-900"
                >
                  {parentCategory.name}
                </Link>
              </>
            ) : null}
            <ChevronRight className="size-3.5 text-zinc-400" />
            <span className="text-zinc-900">{category.name}</span>
          </nav>

          <div className="mt-4 max-w-2xl space-y-2">
            <h1 className="text-3xl font-semibold tracking-tight text-zinc-900 sm:text-4xl">
              {category.name}
            </h1>
            <p className="text-sm leading-relaxed text-zinc-600 sm:text-base">
              {category.description}
            </p>
          </div>

          {subcategories.length > 0 ? (
            <div className="mt-6 flex flex-wrap items-center gap-2">
              {subcategories.map((sub) => (
                <Link
                  key={sub.id}
                  href={`/c/${sub.slug}`}
                  className="inline-flex items-center rounded-full border border-zinc-200 bg-zinc-50 px-3.5 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-600"
                >
                  {sub.name}
                </Link>
              ))}
            </div>
          ) : null}
        </div>
      </section>

      {/* Catalog Explorer */}
      <section className="mx-auto max-w-7xl px-4 pt-8 sm:px-6 lg:px-8">
        <CatalogExplorer
          mode="category"
          lockedCategorySlug={category.slug}
          categories={allCategories}
          subcategories={subcategories}
          brands={brands}
          brandProductCounts={brandProductCounts}
          initialProducts={baseProducts}
        />
      </section>
    </div>
  );
}

export default function CategoryPage({ params }: CategoryPageProps) {
  return (
    <React.Suspense fallback={<CategorySkeleton />}>
      <CategoryContent params={params} />
    </React.Suspense>
  );
}
