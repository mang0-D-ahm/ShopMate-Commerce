"use client";

import { ShoppingBag, Star } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useCart } from "@/context/cart-context";
import { BRANDS, CATEGORIES } from "@/data/mock-catalog";
import { formatMoney } from "@/lib/format";
import type { Product } from "@/types/commerce";

interface ProductCardProps {
  product: Product;
  brandName?: string;
  categoryLabel?: string;
}

export function ProductCard({
  product,
  brandName,
  categoryLabel,
}: ProductCardProps) {
  const { addItem } = useCart();

  const defaultVariant =
    product.variants.find((variant) => variant.isDefault) ?? product.variants[0];
  const primaryImage =
    product.images.find((image) => image.isPrimary) ?? product.images[0];

  const resolvedBrand =
    brandName ??
    BRANDS.find((brand) => brand.id === product.brandId)?.name ??
    "ShopMate";
  const resolvedCategory =
    categoryLabel ??
    CATEGORIES.find((cat) => cat.id === product.categoryId)?.name ??
    "";

  const eyebrow = resolvedCategory
    ? `${resolvedBrand} · ${resolvedCategory}`
    : resolvedBrand;

  const pillLabel = product.isBestSeller
    ? "Best Seller"
    : product.isNewArrival
      ? "New"
      : defaultVariant?.compareAtCents
        ? "Sale"
        : null;

  const handleAddToCart = async () => {
    if (!defaultVariant) return;
    const result = await addItem({
      productId: product.id,
      productSlug: product.slug,
      variantId: defaultVariant.id,
      sku: defaultVariant.sku,
      productName: product.name,
      variantTitle: defaultVariant.title,
      imageUrl: primaryImage?.url ?? "",
      unitPriceCents: defaultVariant.priceCents,
    });
    if (result.added && !result.clamped) {
      toast.success(`Added ${product.name} to cart`, {
        description: `${defaultVariant.title} · ${formatMoney(defaultVariant.priceCents)}`,
      });
    }
  };

  return (
    <article className="group flex flex-col overflow-hidden rounded-lg border border-zinc-200 bg-white shadow-sm transition-all duration-200 hover:shadow-md">
      <Link
        href={`/p/${product.slug}`}
        className="relative aspect-[4/3] w-full overflow-hidden bg-zinc-100"
      >
        {primaryImage ? (
          <Image
            src={primaryImage.url}
            alt={primaryImage.alt || product.name}
            fill
            sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
            className="object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
        ) : null}

        {pillLabel ? (
          <span className="absolute top-3 left-3 inline-flex items-center rounded-full border border-zinc-200/90 bg-white/95 px-2.5 py-0.5 text-[11px] font-semibold tracking-tight text-zinc-900 shadow-xs backdrop-blur-sm">
            {pillLabel}
          </span>
        ) : null}
      </Link>

      <div className="flex flex-1 flex-col justify-between gap-3 p-4">
        <div className="space-y-1.5">
          <p className="truncate text-xs font-medium text-zinc-500">
            {eyebrow}
          </p>

          <Link
            href={`/p/${product.slug}`}
            className="line-clamp-2 min-h-[2.5rem] text-sm font-semibold leading-snug text-zinc-900 transition-colors hover:text-indigo-600"
          >
            {product.name}
          </Link>

          <div className="flex items-center gap-1.5 pt-0.5 text-xs text-zinc-600">
            <Star className="size-3.5 fill-amber-400 text-amber-400" />
            <span className="font-medium text-zinc-900">
              {product.ratingAvg.toFixed(1)}
            </span>
            <span className="text-zinc-400">({product.ratingCount})</span>
          </div>
        </div>

        <div className="space-y-3 pt-1">
          <div className="flex items-baseline gap-2">
            <span className="font-mono text-base font-semibold tracking-tight text-zinc-900">
              {formatMoney(defaultVariant?.priceCents ?? 0)}
            </span>
            {defaultVariant?.compareAtCents ? (
              <span className="font-mono text-xs text-zinc-400 line-through">
                {formatMoney(defaultVariant.compareAtCents)}
              </span>
            ) : null}
          </div>

          <Button
            type="button"
            variant="outline"
            onClick={handleAddToCart}
            disabled={!defaultVariant}
            className="w-full border-zinc-200 bg-white text-zinc-900 transition-colors hover:border-indigo-600 hover:bg-indigo-600 hover:text-white"
          >
            <ShoppingBag className="size-3.5" />
            <span>Add to Cart</span>
          </Button>
        </div>
      </div>
    </article>
  );
}
