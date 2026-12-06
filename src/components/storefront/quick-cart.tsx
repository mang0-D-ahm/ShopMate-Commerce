"use client";

import { ArrowRight, Minus, Plus, ShoppingBag, Trash2 } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  getVariantAvailableStock,
  useCart,
} from "@/context/cart-context";
import { PRODUCTS } from "@/data/mock-db";
import { formatMoney } from "@/lib/format";

function resolveProductSlug(productId: string, storedSlug?: string): string {
  if (storedSlug) return storedSlug;
  return PRODUCTS.find((p) => p.id === productId)?.slug ?? "";
}

export function QuickCart() {
  const {
    items,
    itemCount,
    subtotalCents,
    isDrawerOpen,
    setIsDrawerOpen,
    updateQuantity,
    removeItem,
    clearCart,
  } = useCart();

  return (
    <>
      {/* Floating Quick-Cart Trigger */}
      <button
        type="button"
        onClick={() => setIsDrawerOpen(true)}
        aria-label={`Open shopping cart (${itemCount} items, ${formatMoney(subtotalCents)})`}
        className="fixed right-4 bottom-6 z-40 inline-flex items-center gap-2.5 rounded-full border border-zinc-200 bg-white px-4 py-2.5 text-sm font-medium text-zinc-900 shadow-md transition-all hover:-translate-y-0.5 hover:border-indigo-200 hover:shadow-lg focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:outline-none sm:right-6"
      >
        <span className="relative inline-flex items-center justify-center text-indigo-600">
          <ShoppingBag className="size-4.5" />
        </span>
        <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-indigo-600 px-1.5 py-0.5 font-mono text-xs leading-none font-semibold text-white">
          {itemCount}
        </span>
        <span className="h-3.5 w-px bg-zinc-200" aria-hidden="true" />
        <span className="font-mono text-sm font-semibold text-zinc-900">
          {formatMoney(subtotalCents)}
        </span>
      </button>

      {/* Commerce-Ready Slide-Over Cart Sheet */}
      <Sheet open={isDrawerOpen} onOpenChange={setIsDrawerOpen}>
        <SheetContent
          side="right"
          className="flex w-full flex-col bg-white p-0 sm:max-w-md"
        >
          <SheetHeader className="border-b border-zinc-200 px-6 py-4 pr-12 text-left">
            <div className="flex items-center justify-between gap-2">
              <SheetTitle className="flex items-center gap-2 text-base font-semibold text-zinc-900">
                <ShoppingBag className="size-4 text-indigo-600" />
                <span>Shopping Cart</span>
                <span className="rounded-full bg-zinc-100 px-2 py-0.5 font-mono text-xs font-medium text-zinc-700">
                  {itemCount}
                </span>
              </SheetTitle>

              {items.length > 0 ? (
                <button
                  type="button"
                  onClick={() => clearCart()}
                  className="text-xs font-medium text-zinc-500 transition-colors hover:text-rose-600"
                >
                  Clear
                </button>
              ) : null}
            </div>
            <SheetDescription className="text-xs text-zinc-600">
              Live inventory-checked items in your cart.
            </SheetDescription>
          </SheetHeader>

          {items.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center">
              <div className="flex size-14 items-center justify-center rounded-full border border-zinc-200 bg-zinc-50 text-zinc-500">
                <ShoppingBag className="size-6" />
              </div>
              <h3 className="mt-4 text-base font-semibold text-zinc-900">
                Your shopping cart is empty
              </h3>
              <p className="mt-1.5 max-w-xs text-sm text-zinc-600">
                Explore curated electronics, home goods, and everyday carry
                essentials to get started.
              </p>
              <Button
                asChild
                className="mt-6 bg-indigo-600 text-white hover:bg-indigo-700"
                onClick={() => setIsDrawerOpen(false)}
              >
                <Link href="/search">
                  <span>Browse Catalog</span>
                  <ArrowRight className="size-4" />
                </Link>
              </Button>
            </div>
          ) : (
            <>
              <div className="flex-1 divide-y divide-zinc-200 overflow-y-auto px-6">
                {items.map((item) => {
                  const slug = resolveProductSlug(
                    item.productId,
                    item.productSlug
                  );
                  const productHref = slug ? `/p/${slug}` : "/search";
                  const maxStock = getVariantAvailableStock(item.variantId);
                  const atMaxStock = item.quantity >= maxStock;

                  return (
                    <div key={item.variantId} className="flex gap-4 py-4">
                      <Link
                        href={productHref}
                        onClick={() => setIsDrawerOpen(false)}
                        className="relative size-18 shrink-0 overflow-hidden rounded-lg border border-zinc-200 bg-zinc-50 transition-opacity hover:opacity-90"
                      >
                        <Image
                          src={item.imageUrl}
                          alt={item.productName}
                          fill
                          sizes="72px"
                          className="object-cover"
                        />
                      </Link>

                      <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <Link
                              href={productHref}
                              onClick={() => setIsDrawerOpen(false)}
                              className="block truncate text-sm font-medium text-zinc-900 transition-colors hover:text-indigo-600"
                            >
                              {item.productName}
                            </Link>
                            <p className="mt-0.5 text-xs text-zinc-600">
                              {item.variantTitle} ·{" "}
                              <span className="font-mono">{item.sku}</span>
                            </p>
                            <p className="mt-0.5 font-mono text-[11px] text-zinc-500">
                              {formatMoney(item.unitPriceCents)} each
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => removeItem(item.variantId)}
                            aria-label={`Remove ${item.productName}`}
                            className="rounded-md p-1 text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-rose-600"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </div>

                        <div className="flex items-center justify-between gap-3">
                          <div className="inline-flex items-center rounded-lg border border-zinc-200 bg-zinc-50">
                            <button
                              type="button"
                              onClick={() =>
                                updateQuantity(
                                  item.variantId,
                                  item.quantity - 1
                                )
                              }
                              aria-label={`Decrease quantity for ${item.productName}`}
                              className="flex size-7 items-center justify-center text-zinc-600 transition-colors hover:text-zinc-900"
                            >
                              <Minus className="size-3" />
                            </button>
                            <span className="min-w-7 text-center font-mono text-xs font-medium text-zinc-900">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                updateQuantity(
                                  item.variantId,
                                  item.quantity + 1
                                )
                              }
                              disabled={atMaxStock}
                              title={
                                atMaxStock
                                  ? `Maximum available stock (${maxStock})`
                                  : undefined
                              }
                              aria-label={`Increase quantity for ${item.productName}`}
                              className="flex size-7 items-center justify-center text-zinc-600 transition-colors hover:text-zinc-900 disabled:pointer-events-none disabled:opacity-35"
                            >
                              <Plus className="size-3" />
                            </button>
                          </div>

                          <span className="font-mono text-sm font-semibold text-zinc-900">
                            {formatMoney(item.unitPriceCents * item.quantity)}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <SheetFooter className="border-t border-zinc-200 bg-zinc-50/70 px-6 py-5">
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-medium text-zinc-700">Subtotal</span>
                    <span className="font-mono text-base font-semibold text-zinc-900">
                      {formatMoney(subtotalCents)}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-500">
                    Shipping calculated at checkout · Simulated payment in v1
                  </p>
                  <Separator />
                  <div className="space-y-2 pt-1">
                    <Button
                      asChild
                      className="h-10 w-full bg-indigo-600 text-white hover:bg-indigo-700"
                      onClick={() => setIsDrawerOpen(false)}
                    >
                      <Link href="/checkout">
                        <span>Proceed to Checkout</span>
                        <ArrowRight className="size-4" />
                      </Link>
                    </Button>
                    <Button
                      asChild
                      variant="outline"
                      className="h-9 w-full border-zinc-200 bg-white text-zinc-900 hover:bg-zinc-100"
                      onClick={() => setIsDrawerOpen(false)}
                    >
                      <Link href="/cart">View Full Cart</Link>
                    </Button>
                  </div>
                </div>
              </SheetFooter>
            </>
          )}
        </SheetContent>
      </Sheet>
    </>
  );
}
