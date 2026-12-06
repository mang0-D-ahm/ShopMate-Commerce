"use client";

import { cn } from "cn";
import {
  ArrowRight,
  ChevronDown,
  Heart,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Trash2,
  Truck,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import * as React from "react";
import { toast } from "sonner";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import {
  getVariantAvailableStock,
  getVariantReorderPoint,
  useCart,
} from "@/context/cart-context";
import { useWishlist } from "@/hooks/use-wishlist";
import { formatMoney } from "@/lib/format";
import type {
  CartItem,
  Product,
  ShippingMethod,
} from "@/types/commerce";
import { ProductCard } from "./product-card";

interface CartPageClientProps {
  shippingMethods: ShippingMethod[];
  allProducts: Product[];
  brandNamesById: Record<string, string>;
  categoryNamesById: Record<string, string>;
}

export function CartPageClient({
  shippingMethods,
  allProducts,
  brandNamesById,
  categoryNamesById,
}: CartPageClientProps) {
  const {
    items,
    itemCount,
    subtotalCents,
    selectedShippingMethodId,
    setSelectedShippingMethodId,
    updateQuantity,
    removeItem,
    mergeCartItems,
  } = useCart();
  const { isWishlisted, toggleWishlist } = useWishlist();
  const [mergeDemoOpen, setMergeDemoOpen] = React.useState(false);

  const productById = React.useMemo(
    () => new Map(allProducts.map((p) => [p.id, p])),
    [allProducts]
  );

  const selectedShipping =
    shippingMethods.find((m) => m.id === selectedShippingMethodId) ??
    shippingMethods[0];
  const shippingCents = selectedShipping?.priceCents ?? 0;
  const estimatedTotalCents = subtotalCents + shippingCents;

  const cartProductIds = React.useMemo(
    () => new Set(items.map((item) => item.productId)),
    [items]
  );

  const recommendedProducts = React.useMemo(
    () =>
      allProducts
        .filter((p) => !cartProductIds.has(p.id) && p.status === "active")
        .slice(0, 4),
    [allProducts, cartProductIds]
  );

  // Build deterministic saved-account cart items from mock products for demo merge
  const demoSavedCartItems = React.useMemo<CartItem[]>(() => {
    const first =
      allProducts.find((p) => p.slug === "hearthstone-stagg-pour-over-kettle") ??
      allProducts[0];
    const second =
      allProducts.find((p) => p.slug === "monolith-120gsm-dot-grid-notebook") ??
      allProducts[1];

    return [first, second]
      .filter((p): p is Product => Boolean(p))
      .map((product) => {
        const variant =
          product.variants.find((v) => v.isDefault) ?? product.variants[0];
        const image =
          product.images.find((img) => img.isPrimary) ?? product.images[0];
        return {
          id: `saved-${variant.id}`,
          productId: product.id,
          productSlug: product.slug,
          variantId: variant.id,
          sku: variant.sku,
          productName: product.name,
          variantTitle: variant.title,
          imageUrl: image?.url ?? "",
          unitPriceCents: variant.priceCents,
          quantity: 1,
        };
      });
  }, [allProducts]);

  const handleSaveToWishlist = (item: CartItem) => {
    if (!isWishlisted(item.productId)) {
      toggleWishlist(item.productId);
    }
    removeItem(item.variantId);
    toast.success(`Saved ${item.productName} to wishlist`, {
      description: "Removed from your active cart.",
    });
  };

  const handleSimulateMerge = async () => {
    const result = await mergeCartItems(demoSavedCartItems);
    toast.success("Account cart merged with guest cart", {
      description: `${result.addedCount} added, ${result.updatedCount} quantity updated${
        result.clampedCount > 0 ? `, ${result.clampedCount} stock-clamped` : ""
      }.`,
    });
  };

  return (
    <div className="space-y-14">
      {/* Page Heading */}
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="text-3xl font-semibold tracking-tight text-zinc-900">
          Your Cart{" "}
          <span className="font-mono text-xl font-medium text-zinc-500">
            ({itemCount} {itemCount === 1 ? "item" : "items"})
          </span>
        </h1>
        {items.length > 0 ? (
          <Link
            href="/search"
            className="text-sm font-medium text-indigo-600 transition-colors hover:text-indigo-700"
          >
            Continue Shopping →
          </Link>
        ) : null}
      </div>

      {/* Empty vs Populated Cart */}
      {items.length === 0 ? (
        <div className="space-y-4">
          <div className="flex flex-col items-center justify-center rounded-xl border border-zinc-200 bg-white px-6 py-16 text-center shadow-sm">
            <div className="flex size-14 items-center justify-center rounded-full border border-zinc-200 bg-zinc-50 text-zinc-500">
              <ShoppingBag className="size-6" />
            </div>
            <h2 className="mt-4 text-lg font-semibold text-zinc-900">
              Your cart is currently empty
            </h2>
            <p className="mt-1.5 max-w-md text-sm text-zinc-600">
              Discover everyday electronics, kitchenware, apparel, and studio
              supplies ready for same-day US warehouse dispatch.
            </p>
            <Button
              asChild
              size="lg"
              className="mt-6 h-11 bg-indigo-600 px-6 text-white hover:bg-indigo-700"
            >
              <Link href="/search">
                <span>Explore Storefront</span>
                <ArrowRight className="size-4" />
              </Link>
            </Button>
          </div>

          {/* Discreet Guest-to-Account Cart Merge Demo */}
          <div className="rounded-xl border border-zinc-200 bg-white px-5 py-3.5 shadow-2xs">
            <button
              type="button"
              onClick={() => setMergeDemoOpen((prev) => !prev)}
              aria-expanded={mergeDemoOpen}
              className="flex w-full items-center justify-between text-left text-xs font-medium text-zinc-600 transition-colors hover:text-zinc-900"
            >
              <span className="inline-flex items-center gap-2">
                <Sparkles className="size-3.5 text-indigo-600" />
                <span>Guest-to-Account Cart Merge (Demo)</span>
              </span>
              <ChevronDown
                className={cn(
                  "size-4 transition-transform duration-150",
                  mergeDemoOpen && "rotate-180"
                )}
              />
            </button>
            {mergeDemoOpen ? (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-zinc-100 pt-3">
                <p className="text-xs text-zinc-600">
                  Simulate signing in to merge 2 saved customer items into your
                  guest cart with live warehouse stock clamping.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleSimulateMerge}
                >
                  Simulate Sign-In Cart Merge
                </Button>
              </div>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
          {/* Left Column (lg:col-span-8): Cart Items + Merge Demo Bar */}
          <div className="space-y-4 lg:col-span-8">
            <div className="divide-y divide-zinc-200 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm">
              {items.map((item) => {
                const product = productById.get(item.productId);
                const slug = item.productSlug || product?.slug || "";
                const productHref = slug ? `/p/${slug}` : "/search";
                const availableStock = getVariantAvailableStock(item.variantId);
                const reorderPoint = getVariantReorderPoint(item.variantId);
                const atMaxStock = item.quantity >= availableStock;

                const stockStatusKey =
                  availableStock <= 0
                    ? "out_of_stock"
                    : availableStock <= reorderPoint
                      ? "low_stock"
                      : "in_stock";
                const stockLabel =
                  availableStock <= 0
                    ? "Out of Stock"
                    : availableStock <= reorderPoint
                      ? `Low Stock · ${availableStock} left`
                      : "In Stock";

                return (
                  <div
                    key={item.variantId}
                    className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:gap-5 sm:p-6"
                  >
                    <Link
                      href={productHref}
                      className="relative size-24 shrink-0 overflow-hidden rounded-lg border border-zinc-200 bg-zinc-100 transition-opacity hover:opacity-90"
                    >
                      <Image
                        src={item.imageUrl}
                        alt={item.productName}
                        fill
                        sizes="96px"
                        className="object-cover"
                      />
                    </Link>

                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 space-y-1">
                          <Link
                            href={productHref}
                            className="block truncate text-base font-semibold text-zinc-900 transition-colors hover:text-indigo-600"
                          >
                            {item.productName}
                          </Link>
                          <p className="text-xs text-zinc-600">
                            {item.variantTitle} ·{" "}
                            <span className="font-mono text-zinc-500">
                              {item.sku}
                            </span>
                          </p>
                        </div>

                        <p className="font-mono text-base font-semibold text-zinc-900">
                          {formatMoney(item.unitPriceCents * item.quantity)}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5">
                        <StatusBadge
                          status={
                            stockStatusKey === "in_stock"
                              ? "delivered"
                              : stockStatusKey === "low_stock"
                                ? "pending"
                                : "cancelled"
                          }
                          label={stockLabel}
                        />
                        <span className="font-mono text-xs text-zinc-500">
                          {formatMoney(item.unitPriceCents)} each
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                        {/* Quantity Stepper */}
                        <div className="inline-flex h-9 items-center rounded-lg border border-zinc-200 bg-zinc-50">
                          <button
                            type="button"
                            onClick={() =>
                              updateQuantity(item.variantId, item.quantity - 1)
                            }
                            aria-label={`Decrease quantity for ${item.productName}`}
                            className="flex h-full w-9 items-center justify-center text-zinc-600 transition-colors hover:text-zinc-900"
                          >
                            <Minus className="size-3.5" />
                          </button>
                          <span className="min-w-9 text-center font-mono text-sm font-medium text-zinc-900">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              updateQuantity(item.variantId, item.quantity + 1)
                            }
                            disabled={atMaxStock}
                            title={
                              atMaxStock
                                ? `Maximum available stock (${availableStock})`
                                : undefined
                            }
                            aria-label={`Increase quantity for ${item.productName}`}
                            className="flex h-full w-9 items-center justify-center text-zinc-600 transition-colors hover:text-zinc-900 disabled:pointer-events-none disabled:opacity-35"
                          >
                            <Plus className="size-3.5" />
                          </button>
                        </div>

                        {/* Actions */}
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => handleSaveToWishlist(item)}
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-600 transition-colors hover:text-indigo-600"
                          >
                            <Heart className="size-3.5" />
                            <span>Save to Wishlist</span>
                          </button>
                          <span
                            className="h-3.5 w-px bg-zinc-200"
                            aria-hidden="true"
                          />
                          <button
                            type="button"
                            onClick={() => removeItem(item.variantId)}
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 transition-colors hover:text-rose-600"
                          >
                            <Trash2 className="size-3.5" />
                            <span>Remove</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Subtle Collapsible Guest-to-Account Cart Merge (Demo) */}
            <div className="rounded-xl border border-zinc-200 bg-white px-5 py-3.5 shadow-2xs">
              <button
                type="button"
                onClick={() => setMergeDemoOpen((prev) => !prev)}
                aria-expanded={mergeDemoOpen}
                className="flex w-full items-center justify-between text-left text-xs font-medium text-zinc-600 transition-colors hover:text-zinc-900"
              >
                <span className="inline-flex items-center gap-2">
                  <Sparkles className="size-3.5 text-indigo-600" />
                  <span>Guest-to-Account Cart Merge (Demo)</span>
                </span>
                <ChevronDown
                  className={cn(
                    "size-4 transition-transform duration-150",
                    mergeDemoOpen && "rotate-180"
                  )}
                />
              </button>
              {mergeDemoOpen ? (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-zinc-100 pt-3">
                  <p className="text-xs text-zinc-600">
                    Test merging saved account items into your current guest
                    cart by variantId with live warehouse stock clamping.
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleSimulateMerge}
                  >
                    Simulate Sign-In Cart Merge
                  </Button>
                </div>
              ) : null}
            </div>
          </div>

          {/* Right Column (lg:col-span-4): Sticky Order Summary */}
          <aside className="lg:col-span-4">
            <div className="space-y-5 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm lg:sticky lg:top-24">
              <h2 className="text-lg font-semibold text-zinc-900">
                Order Summary
              </h2>

              {/* Shipping Estimator */}
              <div className="space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-zinc-700 uppercase">
                  <Truck className="size-3.5 text-indigo-600" />
                  <span>Shipping Estimator</span>
                </div>
                <div className="space-y-2">
                  {shippingMethods.map((method) => {
                    const selected = method.id === selectedShipping?.id;
                    return (
                      <button
                        key={method.id}
                        type="button"
                        onClick={() => setSelectedShippingMethodId(method.id)}
                        className={cn(
                          "flex w-full items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-left transition-all",
                          selected
                            ? "border-indigo-600 bg-indigo-50/50 shadow-2xs"
                            : "border-zinc-200 bg-white hover:border-zinc-300 hover:bg-zinc-50"
                        )}
                      >
                        <div className="min-w-0">
                          <p
                            className={cn(
                              "text-xs font-semibold",
                              selected ? "text-indigo-700" : "text-zinc-900"
                            )}
                          >
                            {method.name} · {method.carrier}
                          </p>
                          <p className="text-[11px] text-zinc-500">
                            {method.estimatedDays}
                          </p>
                        </div>
                        <span className="shrink-0 font-mono text-xs font-semibold text-zinc-900">
                          {formatMoney(method.priceCents)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <Separator />

              {/* Cost Breakdown */}
              <div className="space-y-2.5 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-zinc-600">Subtotal</span>
                  <span className="font-mono font-medium text-zinc-900">
                    {formatMoney(subtotalCents)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-zinc-600">Estimated Shipping</span>
                  <span className="font-mono font-medium text-zinc-900">
                    {formatMoney(shippingCents)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-zinc-600">
                    <span>Tax</span>
                    <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium text-zinc-500">
                      v1: no tax
                    </span>
                  </span>
                  <span className="font-mono text-zinc-600">$0.00</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-zinc-600">Discounts</span>
                  <span className="font-mono text-zinc-600">$0.00</span>
                </div>

                <Separator className="my-1" />

                <div className="flex items-center justify-between pt-1">
                  <span className="text-base font-semibold text-zinc-900">
                    Estimated Total
                  </span>
                  <span className="font-mono text-xl font-semibold text-zinc-900">
                    {formatMoney(estimatedTotalCents)}
                  </span>
                </div>
              </div>

              <div className="space-y-2.5 pt-1">
                <Button
                  asChild
                  size="lg"
                  className="h-11 w-full bg-indigo-600 text-sm font-medium text-white shadow-xs hover:bg-indigo-700"
                >
                  <Link href="/checkout">
                    <span>Proceed to Checkout</span>
                    <ArrowRight className="size-4" />
                  </Link>
                </Button>

                <Button
                  asChild
                  variant="outline"
                  className="h-10 w-full border-zinc-200 bg-white text-zinc-900 hover:bg-zinc-50"
                >
                  <Link href="/search">Continue Shopping</Link>
                </Button>
              </div>

              <p className="flex items-start gap-2 text-xs leading-relaxed text-zinc-500">
                <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-indigo-600" />
                <span>
                  Checkout simulates payment status in v1 — no real card details
                  are required.
                </span>
              </p>
            </div>
          </aside>
        </div>
      )}

      {/* Recommended Products Section */}
      {recommendedProducts.length > 0 ? (
        <section className="border-t border-zinc-200 pt-12">
          <div className="flex items-end justify-between gap-4">
            <div className="space-y-1">
              <p className="text-xs font-semibold tracking-wide text-indigo-600 uppercase">
                Complete Your Order
              </p>
              <h2 className="text-2xl font-semibold tracking-tight text-zinc-900">
                Popular Picks
              </h2>
            </div>
            <Link
              href="/search"
              className="text-sm font-medium text-indigo-600 transition-colors hover:text-indigo-700"
            >
              Browse catalog →
            </Link>
          </div>

          <div className="mt-7 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {recommendedProducts.map((product) => (
              <ProductCard
                key={product.id}
                product={product}
                brandName={brandNamesById[product.brandId]}
                categoryLabel={categoryNamesById[product.categoryId]}
              />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
