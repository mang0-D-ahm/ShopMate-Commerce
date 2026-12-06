"use client";

import { cn } from "cn";
import { Heart, ShoppingBag, Trash2 } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  getVariantAvailableStock,
  getVariantReorderPoint,
  useCart,
} from "@/context/cart-context";
import { BRANDS, PRODUCTS } from "@/data/mock-db";
import { formatMoney } from "@/lib/format";
import { useWishlist } from "@/hooks/use-wishlist";

export function WishlistSkeleton() {
  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
        <Skeleton className="h-8 w-52" />
        <Skeleton className="mt-2 h-4 w-72" />
      </div>
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3">
        <Skeleton className="h-80 rounded-xl" />
        <Skeleton className="h-80 rounded-xl" />
        <Skeleton className="h-80 rounded-xl" />
      </div>
    </div>
  );
}

export function WishlistClient() {
  const { wishlistIds, toggleWishlist } = useWishlist();
  const { addItem } = useCart();

  const savedProducts = React.useMemo(() => {
    const byId = new Map(PRODUCTS.map((p) => [p.id, p]));
    return wishlistIds
      .map((id) => byId.get(id))
      .filter((p): p is NonNullable<typeof p> => Boolean(p));
  }, [wishlistIds]);

  const handleMoveToCart = async (productId: string) => {
    const product = savedProducts.find((p) => p.id === productId);
    if (!product) return;

    const defaultVariant =
      product.variants.find((v) => v.isDefault) ?? product.variants[0];
    if (!defaultVariant) return;

    const primaryImage =
      product.images.find((img) => img.isPrimary) ?? product.images[0];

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

    if (result.added) {
      if (wishlistIds.includes(product.id)) {
        toggleWishlist(product.id);
      }
      toast.success(`Moved ${product.name} to cart`, {
        description: `${defaultVariant.title} · ${formatMoney(defaultVariant.priceCents)}`,
      });
    }
  };

  const handleRemove = (productId: string, productName: string) => {
    toggleWishlist(productId);
    toast.info(`Removed ${productName} from your wishlist`);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
            Saved Wishlist ({savedProducts.length})
          </h1>
          <p className="text-sm text-zinc-600">
            Keep track of favorite items and move ready-to-ship gear into your
            cart anytime.
          </p>
        </div>

        <Button
          asChild
          variant="outline"
          className="border-zinc-200 text-zinc-700 hover:bg-zinc-50"
        >
          <Link href="/search">Browse Catalog</Link>
        </Button>
      </div>

      {savedProducts.length === 0 ? (
        <div className="rounded-xl border border-zinc-200 bg-white px-6 py-16 text-center shadow-sm">
          <div className="mx-auto flex size-12 items-center justify-center rounded-full border border-zinc-200 bg-zinc-50 text-zinc-500">
            <Heart className="size-5" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-zinc-900">
            Your wishlist is empty
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-zinc-500">
            Save products while browsing to compare options, watch stock
            availability, or add them to your cart later.
          </p>
          <Button
            asChild
            className="mt-6 bg-indigo-600 text-white hover:bg-indigo-700"
          >
            <Link href="/search">Browse Catalog</Link>
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {savedProducts.map((product) => {
            const defaultVariant =
              product.variants.find((v) => v.isDefault) ?? product.variants[0];
            const primaryImage =
              product.images.find((img) => img.isPrimary) ?? product.images[0];
            const brandName =
              BRANDS.find((b) => b.id === product.brandId)?.name ?? "ShopMate";

            const available = defaultVariant
              ? getVariantAvailableStock(defaultVariant.id)
              : 0;
            const reorderPoint = defaultVariant
              ? getVariantReorderPoint(defaultVariant.id)
              : 0;

            const isOutOfStock = available <= 0;
            const isLowStock =
              !isOutOfStock && available <= Math.max(reorderPoint, 5);

            const stockLabel = isOutOfStock
              ? "Out of Stock"
              : isLowStock
                ? "Low Stock"
                : "In Stock";

            const stockPillClass = isOutOfStock
              ? "border-rose-200 bg-rose-50 text-rose-700"
              : isLowStock
                ? "border-amber-200 bg-amber-50 text-amber-700"
                : "border-emerald-200 bg-emerald-50 text-emerald-700";

            return (
              <article
                key={product.id}
                className="group flex flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm transition-shadow hover:shadow-md"
              >
                <Link
                  href={`/p/${product.slug}`}
                  className="relative aspect-[4/3] w-full overflow-hidden bg-zinc-100"
                >
                  {primaryImage ? (
                    <Image
                      src={primaryImage.url}
                      alt={primaryImage.alt || product.name}
                      fill
                      sizes="(max-width: 640px) 100vw, (max-width: 1280px) 50vw, 33vw"
                      className="object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                    />
                  ) : null}
                  <span
                    className={cn(
                      "absolute top-3 left-3 inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium shadow-xs",
                      stockPillClass
                    )}
                  >
                    {stockLabel}
                  </span>
                </Link>

                <div className="flex flex-1 flex-col justify-between gap-4 p-5">
                  <div className="space-y-1.5">
                    <p className="text-xs font-medium text-zinc-500">
                      {brandName}
                    </p>
                    <Link
                      href={`/p/${product.slug}`}
                      className="line-clamp-2 text-sm font-semibold text-zinc-900 transition-colors hover:text-indigo-600"
                    >
                      {product.name}
                    </Link>
                    {defaultVariant ? (
                      <div className="flex items-baseline justify-between gap-2 pt-1">
                        <span className="truncate text-xs text-zinc-500">
                          {defaultVariant.title}
                        </span>
                        <span className="font-mono text-sm font-semibold text-zinc-900">
                          {formatMoney(defaultVariant.priceCents)}
                        </span>
                      </div>
                    ) : null}
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <Button
                      type="button"
                      disabled={isOutOfStock || !defaultVariant}
                      onClick={() => handleMoveToCart(product.id)}
                      className="flex-1 bg-indigo-600 text-white hover:bg-indigo-700 disabled:bg-zinc-200 disabled:text-zinc-500"
                    >
                      <ShoppingBag className="size-4" />
                      <span>
                        {isOutOfStock ? "Out of Stock" : "Move to Cart"}
                      </span>
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      onClick={() => handleRemove(product.id, product.name)}
                      aria-label={`Remove ${product.name} from wishlist`}
                      title="Remove from wishlist"
                      className="border-zinc-200 text-zinc-600 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
