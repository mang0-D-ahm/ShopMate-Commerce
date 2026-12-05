import { cn } from "cn";
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import type { Product } from "@/types/commerce";
import { ProductCard } from "./product-card";

interface ProductGridSectionProps {
  eyebrow: string;
  title: string;
  subtitle?: string;
  viewAllHref: string;
  viewAllLabel?: string;
  products: Product[];
  brandNamesById?: Record<string, string>;
  categoryNamesById?: Record<string, string>;
  surface?: "white" | "zinc";
}

export function ProductGridSection({
  eyebrow,
  title,
  subtitle,
  viewAllHref,
  viewAllLabel = "View all",
  products,
  brandNamesById,
  categoryNamesById,
  surface = "white",
}: ProductGridSectionProps) {
  return (
    <section
      className={cn(
        "py-14 lg:py-20",
        surface === "white"
          ? "border-t border-zinc-200/80 bg-white"
          : "border-t border-zinc-200/80 bg-zinc-50"
      )}
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-end">
          <div className="space-y-1.5">
            <p className="text-xs font-semibold tracking-wide text-indigo-600 uppercase">
              {eyebrow}
            </p>
            <h2 className="text-2xl font-semibold tracking-tight text-zinc-900 sm:text-3xl">
              {title}
            </h2>
            {subtitle ? (
              <p className="text-sm text-zinc-600">{subtitle}</p>
            ) : null}
          </div>

          <Link
            href={viewAllHref}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-indigo-600 transition-colors hover:text-indigo-700"
          >
            <span>{viewAllLabel}</span>
            <ArrowRight className="size-4" />
          </Link>
        </div>

        <div className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {products.map((product) => (
            <ProductCard
              key={product.id}
              product={product}
              brandName={brandNamesById?.[product.brandId]}
              categoryLabel={categoryNamesById?.[product.categoryId]}
            />
          ))}
        </div>
      </div>
    </section>
  );
}
