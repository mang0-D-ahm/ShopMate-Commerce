"use client";

import {
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Mail,
  MapPin,
  PackageSearch,
  Truck,
  User,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import * as React from "react";
import { toast } from "sonner";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { useOrders } from "@/context/orders-context";
import { apiGet, IS_API_MODE } from "@/lib/api-client";
import { formatDate, formatMoney } from "@/lib/format";
import type { Order } from "@/types/commerce";

interface OrderConfirmationClientProps {
  orderNumber: string;
}

export function OrderConfirmationClient({
  orderNumber,
}: OrderConfirmationClientProps) {
  const { getOrderByNumber } = useOrders();
  const contextOrder = getOrderByNumber(orderNumber);
  const [fetchedOrder, setFetchedOrder] = React.useState<Order | null>(null);
  const order = contextOrder ?? fetchedOrder;
  const [copied, setCopied] = React.useState(false);

  React.useEffect(() => {
    if (!IS_API_MODE || contextOrder) return;
    let cancelled = false;
    void apiGet<Order>(
      `/v1/account/orders/${encodeURIComponent(orderNumber)}`,
      { realm: "customer" }
    )
      .then((res) => {
        if (!cancelled) setFetchedOrder(res);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [contextOrder, orderNumber]);

  const handleCopyOrderNumber = async () => {
    if (!order) return;
    try {
      await navigator.clipboard.writeText(order.orderNumber);
      setCopied(true);
      toast.success(`Copied ${order.orderNumber}`);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.info(`Order number: ${order.orderNumber}`);
    }
  };

  if (!order) {
    return (
      <div className="mx-auto max-w-2xl rounded-xl border border-zinc-200 bg-white p-8 text-center shadow-sm sm:p-10">
        <div className="mx-auto flex size-14 items-center justify-center rounded-full border border-zinc-200 bg-zinc-50 text-zinc-500">
          <PackageSearch className="size-6" />
        </div>
        <h1 className="mt-4 text-xl font-semibold text-zinc-900">
          Order not found
        </h1>
        <p className="mt-2 text-sm text-zinc-600">
          We couldn&apos;t locate an order matching{" "}
          <span className="font-mono font-semibold text-zinc-900">
            {orderNumber}
          </span>
          . Check your order number or track an existing order below.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Button
            asChild
            className="bg-indigo-600 text-white hover:bg-indigo-700"
          >
            <Link href="/track">Go to Order Tracking</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/search">Browse Catalog</Link>
          </Button>
        </div>
      </div>
    );
  }

  const addr = order.shippingAddressSnapshot;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm">
        {/* Header Banner */}
        <div className="border-b border-zinc-200 bg-zinc-50/70 px-6 py-8 text-center sm:px-8">
          <div className="mx-auto flex size-14 items-center justify-center rounded-full border border-emerald-200 bg-emerald-50 text-emerald-700">
            <CheckCircle2 className="size-7" />
          </div>
          <h1 className="mt-4 text-2xl font-semibold tracking-tight text-zinc-900 sm:text-3xl">
            Thank you! Your order has been placed.
          </h1>
          <p className="mt-2 inline-flex items-center gap-1.5 text-sm text-zinc-600">
            <Mail className="size-4 text-zinc-400" />
            <span>
              Confirmation notice prepared for{" "}
              <strong className="font-medium text-zinc-900">
                {order.customerEmail}
              </strong>
            </span>
          </p>

          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            <span className="text-xs font-medium text-zinc-500">
              Order Number:
            </span>
            <button
              type="button"
              onClick={handleCopyOrderNumber}
              className="inline-flex items-center gap-2 rounded-lg border border-zinc-200 bg-white px-3.5 py-1.5 font-mono text-sm font-semibold text-zinc-900 shadow-2xs transition-colors hover:border-indigo-200 hover:text-indigo-600"
            >
              <span>{order.orderNumber}</span>
              {copied ? (
                <Check className="size-3.5 text-emerald-600" />
              ) : (
                <Copy className="size-3.5 text-zinc-400" />
              )}
            </button>
            <span className="text-xs text-zinc-500">
              · Placed {formatDate(order.createdAt)}
            </span>
          </div>
        </div>

        <div className="space-y-6 p-6 sm:p-8">
          {/* 3-Pill Status Strip */}
          <div className="grid grid-cols-1 gap-3 rounded-lg border border-zinc-200 bg-zinc-50/70 p-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold tracking-wide text-zinc-500 uppercase">
                Order Status
              </p>
              <StatusBadge status={order.status} />
            </div>
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold tracking-wide text-zinc-500 uppercase">
                Payment Status (Simulated)
              </p>
              <StatusBadge status={order.paymentStatus} />
            </div>
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold tracking-wide text-zinc-500 uppercase">
                Fulfillment Status
              </p>
              <StatusBadge status={order.fulfillmentStatus} />
            </div>
          </div>

          {/* Shipping Snapshot & Method */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-lg border border-zinc-200 p-4">
              <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-zinc-700 uppercase">
                <MapPin className="size-3.5 text-indigo-600" />
                <span>Shipping Destination</span>
              </div>
              <div className="mt-2.5 space-y-0.5 text-sm text-zinc-600">
                <p className="font-medium text-zinc-900">{addr.fullName}</p>
                <p>{addr.line1}</p>
                {addr.line2 ? <p>{addr.line2}</p> : null}
                <p>
                  {addr.city}, {addr.state}{" "}
                  <span className="font-mono">{addr.postalCode}</span>
                </p>
                {addr.phone ? (
                  <p className="pt-1 font-mono text-xs text-zinc-500">
                    {addr.phone}
                  </p>
                ) : null}
              </div>
            </div>

            <div className="rounded-lg border border-zinc-200 p-4">
              <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-zinc-700 uppercase">
                <Truck className="size-3.5 text-indigo-600" />
                <span>Shipping Method</span>
              </div>
              <div className="mt-2.5 space-y-1 text-sm text-zinc-600">
                <p className="font-medium text-zinc-900">
                  {order.shippingMethodName}
                </p>
                <p className="text-xs text-zinc-500">
                  Dispatched from the closest US warehouse (NJ, TX, or NV).
                </p>
              </div>
            </div>
          </div>

          <Separator />

          {/* Itemized Order Summary */}
          <div className="space-y-3">
            <h2 className="text-sm font-semibold text-zinc-900">
              Items Ordered ({order.items.length})
            </h2>
            <div className="divide-y divide-zinc-200 rounded-lg border border-zinc-200">
              {order.items.map((item) => (
                <div key={item.id} className="flex items-center gap-3.5 p-3.5">
                  <div className="relative size-14 shrink-0 overflow-hidden rounded-md border border-zinc-200 bg-zinc-50">
                    <Image
                      src={item.imageUrl}
                      alt={item.productName}
                      fill
                      sizes="56px"
                      className="object-cover"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-zinc-900">
                      {item.productName}
                    </p>
                    <p className="text-xs text-zinc-500">
                      {item.variantTitle} ·{" "}
                      <span className="font-mono">{item.sku}</span> · Qty{" "}
                      <span className="font-mono font-medium text-zinc-700">
                        {item.quantity}
                      </span>
                    </p>
                  </div>
                  <span className="shrink-0 font-mono text-sm font-semibold text-zinc-900">
                    {formatMoney(item.totalCents)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Totals Breakdown */}
          <div className="space-y-2 rounded-lg border border-zinc-200 bg-zinc-50/60 p-4 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-zinc-600">Subtotal</span>
              <span className="font-mono text-zinc-900">
                {formatMoney(order.subtotalCents)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-zinc-600">Shipping</span>
              <span className="font-mono text-zinc-900">
                {formatMoney(order.shippingCents)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-zinc-600">Tax</span>
              <span className="font-mono text-zinc-600">
                {formatMoney(order.taxCents)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-zinc-600">Discounts</span>
              <span className="font-mono text-zinc-600">
                {order.discountCents > 0
                  ? `-${formatMoney(order.discountCents)}`
                  : "$0.00"}
              </span>
            </div>
            <Separator className="my-1" />
            <div className="flex items-center justify-between pt-1">
              <span className="text-base font-semibold text-zinc-900">
                Total
              </span>
              <span className="font-mono text-lg font-semibold text-zinc-900">
                {formatMoney(order.totalCents)}
              </span>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-col gap-3 pt-2 sm:flex-row">
            <Button
              asChild
              size="lg"
              className="h-11 flex-1 bg-indigo-600 text-white hover:bg-indigo-700"
            >
              <Link
                href={`/track?order=${encodeURIComponent(order.orderNumber)}&email=${encodeURIComponent(order.customerEmail)}`}
              >
                <PackageSearch className="size-4" />
                <span>Track Order</span>
              </Link>
            </Button>

            <Button
              asChild
              variant="outline"
              size="lg"
              className="h-11 border-zinc-200 bg-white text-zinc-900 hover:bg-zinc-50"
            >
              <Link href="/account">
                <User className="size-4 text-zinc-600" />
                <span>View in Customer Portal</span>
              </Link>
            </Button>

            <Button
              asChild
              variant="ghost"
              size="lg"
              className="h-11 text-zinc-700 hover:bg-zinc-100"
            >
              <Link href="/search">
                <span>Continue Shopping</span>
                <ArrowRight className="size-4" />
              </Link>
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
