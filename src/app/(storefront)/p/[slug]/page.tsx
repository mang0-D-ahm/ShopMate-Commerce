import { ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import * as React from "react";
import { ProductCard } from "@/components/storefront/product-card";
import { ProductDetailClient } from "@/components/storefront/product-detail-client";
import { Skeleton } from "@/components/ui/skeleton";
import { mockApi } from "@/lib/api-mock";

interface ProductPageProps {
  params: Promise<{ slug: string }>;
}

export async function generateStaticParams() {
  const products = await mockApi.store.getProducts();
  return products.map((product) => ({ slug: product.slug }));
}

export async function generateMetadata({
  params,
}: ProductPageProps): Promise<Metadata> {
  const { slug } = await params;
  const detail = await mockApi.store.getProductBySlug(slug);
  if (!detail) {
    return { title: "Product Not Found | ShopMate Commerce" };
  }
  return {
    title: `${detail.product.name} | ShopMate Commerce`,
    description: detail.product.shortDesc,
  };
}

function ProductDetailSkeleton() {
  return (
    <div className="bg-zinc-50 pb-20">
      <div className="border-b border-zinc-200 bg-white">
        <div className="mx-auto max-w-7xl px-4 py-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-2">
            <Skeleton className="h-3.5 w-10" />
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="h-3.5 w-40" />
          </div>
        </div>
      </div>

      <section className="mx-auto max-w-7xl px-4 pt-8 sm:px-6 lg:px-8 lg:pt-12">
        <div className="space-y-14">
          <div className="grid grid-cols-1 items-start gap-10 lg:grid-cols-12 lg:gap-14">
            <div className="space-y-4 lg:col-span-7">
              <Skeleton className="aspect-[4/3] w-full rounded-xl" />
              <div className="flex gap-3">
                <Skeleton className="size-20 rounded-lg" />
                <Skeleton className="size-20 rounded-lg" />
              </div>
            </div>

            <div className="space-y-5 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm sm:p-7 lg:col-span-5">
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="h-8 w-3/4" />
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-7 w-28" />
              <div className="flex gap-2">
                <Skeleton className="h-9 w-28 rounded-lg" />
                <Skeleton className="h-9 w-28 rounded-lg" />
              </div>
              <Skeleton className="h-12 w-full rounded-lg" />
              <div className="flex gap-3">
                <Skeleton className="h-11 w-28 rounded-lg" />
                <Skeleton className="h-11 flex-1 rounded-lg" />
              </div>
              <Skeleton className="h-10 w-full rounded-lg" />
            </div>
          </div>

          <div className="rounded-xl border border-zinc-200 bg-white p-6 sm:p-8">
            <Skeleton className="h-10 w-72 rounded-lg" />
            <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
              <Skeleton className="h-36 rounded-lg lg:col-span-5" />
              <Skeleton className="h-44 rounded-lg lg:col-span-7" />
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

async function ProductContent({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const [detail, allCategories, allBrands] = await Promise.all([
    mockApi.store.getProductBySlug(slug),
    mockApi.store.getCategories(),
    mockApi.store.getBrands(),
  ]);

  if (!detail) {
    notFound();
  }

  const {
    product,
    category,
    parentCategory,
    brand,
    reviews,
    questions,
    availableStockByVariant,
    reorderPointByVariant,
    warehouseStockByVariant,
    relatedProducts,
  } = detail;

  const brandNamesById = Object.fromEntries(
    allBrands.map((b) => [b.id, b.name])
  );
  const categoryNamesById = Object.fromEntries(
    allCategories.map((c) => [c.id, c.name])
  );

  return (
    <div className="bg-zinc-50 pb-20">
      {/* Minimalist Top Breadcrumb Trail */}
      <div className="border-b border-zinc-200 bg-white">
        <div className="mx-auto max-w-7xl px-4 py-4 sm:px-6 lg:px-8">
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
            {category ? (
              <>
                <ChevronRight className="size-3.5 text-zinc-400" />
                <Link
                  href={`/c/${category.slug}`}
                  className="transition-colors hover:text-zinc-900"
                >
                  {category.name}
                </Link>
              </>
            ) : null}
            <ChevronRight className="size-3.5 text-zinc-400" />
            <span className="truncate text-zinc-900">{product.name}</span>
          </nav>
        </div>
      </div>

      {/* Product Detail Buy Box + Tabs */}
      <section className="mx-auto max-w-7xl px-4 pt-8 sm:px-6 lg:px-8 lg:pt-12">
        <ProductDetailClient
          product={product}
          category={category}
          brand={brand}
          initialReviews={reviews}
          initialQuestions={questions}
          availableStockByVariant={availableStockByVariant}
          reorderPointByVariant={reorderPointByVariant}
          warehouseStockByVariant={warehouseStockByVariant}
        />
      </section>

      {/* Related Products 4-Column Grid */}
      {relatedProducts.length > 0 ? (
        <section className="mx-auto mt-16 max-w-7xl border-t border-zinc-200 px-4 pt-12 sm:px-6 lg:px-8">
          <div className="flex items-end justify-between gap-4">
            <div className="space-y-1">
              <p className="text-xs font-semibold tracking-wide text-indigo-600 uppercase">
                Curated Pairings
              </p>
              <h2 className="text-2xl font-semibold tracking-tight text-zinc-900">
                Related Products
              </h2>
            </div>
            {category ? (
              <Link
                href={`/c/${category.slug}`}
                className="text-sm font-medium text-indigo-600 transition-colors hover:text-indigo-700"
              >
                Explore {category.name} →
              </Link>
            ) : null}
          </div>

          <div className="mt-7 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {relatedProducts.map((related) => (
              <ProductCard
                key={related.id}
                product={related}
                brandName={brandNamesById[related.brandId]}
                categoryLabel={categoryNamesById[related.categoryId]}
              />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

export default function ProductPage({ params }: ProductPageProps) {
  return (
    <React.Suspense fallback={<ProductDetailSkeleton />}>
      <ProductContent params={params} />
    </React.Suspense>
  );
}
