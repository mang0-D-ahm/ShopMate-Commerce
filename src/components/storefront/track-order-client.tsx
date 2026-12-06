"use client";

import { cn } from "cn";
import {
  AlertCircle,
  Check,
  Clock,
  MapPin,
  Package,
  PackageCheck,
  Search,
  Truck,
} from "lucide-react";
import Image from "next/image";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import * as React from "react";
import { StatusBadge } from "@/components/shared/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { useOrders, type TrackedOrderResult } from "@/context/orders-context";
import { apiPost, IS_API_MODE } from "@/lib/api-client";
import { formatDate, formatMoney, formatStatusLabel } from "@/lib/format";
import type { Order, OrderStatus, Shipment } from "@/types/commerce";

export interface SampleTrackOrder {
  orderNumber: string;
  email: string;
  status: OrderStatus;
  label: string;
}

interface TrackOrderClientProps {
  sampleOrders: SampleTrackOrder[];
}

const LIFECYCLE_STEPS: { key: string; label: string }[] = [
  { key: "pending", label: "Pending" },
  { key: "confirmed", label: "Confirmed" },
  { key: "processing", label: "Processing" },
  { key: "shipped", label: "Shipped" },
  { key: "delivered", label: "Delivered" },
];

function getLifecycleStepIndex(status: OrderStatus): number {
  switch (status) {
    case "pending":
      return 0;
    case "confirmed":
      return 1;
    case "processing":
      return 2;
    case "partially_shipped":
    case "shipped":
      return 3;
    case "delivered":
    case "completed":
      return 4;
    case "cancelled":
    case "on_hold":
    default:
      return -1;
  }
}

const timestampFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "UTC",
  timeZoneName: "short",
});

function formatEventTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return timestampFormatter.format(d);
}

export function TrackOrderSkeleton() {
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
        <Skeleton className="h-6 w-48" />
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Skeleton className="h-10 rounded-lg" />
          <Skeleton className="h-10 rounded-lg" />
          <Skeleton className="h-10 rounded-lg" />
        </div>
        <div className="mt-4 flex gap-2">
          <Skeleton className="h-7 w-36 rounded-full" />
          <Skeleton className="h-7 w-40 rounded-full" />
          <Skeleton className="h-7 w-36 rounded-full" />
        </div>
      </div>
      <Skeleton className="h-64 w-full rounded-xl" />
    </div>
  );
}

export function TrackOrderClient({ sampleOrders }: TrackOrderClientProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { trackOrder } = useOrders();

  const urlOrder = searchParams.get("order")?.trim() ?? "";
  const urlEmail = searchParams.get("email")?.trim() ?? "";
  const urlKey = `${urlOrder}|${urlEmail}`;

  const [draft, setDraft] = React.useState<{
    key: string;
    order: string;
    email: string;
  }>({
    key: urlKey,
    order: urlOrder,
    email: urlEmail,
  });

  const orderInput = draft.key === urlKey ? draft.order : urlOrder;
  const emailInput = draft.key === urlKey ? draft.email : urlEmail;

  const hasLookupQuery = urlOrder.length > 0 && urlEmail.length > 0;
  const mockTrackedResult = hasLookupQuery
    ? trackOrder(urlOrder, urlEmail)
    : null;

  const [apiTrackedState, setApiTrackedState] = React.useState<{
    key: string;
    result: TrackedOrderResult | null;
  }>({ key: "", result: null });

  React.useEffect(() => {
    if (!IS_API_MODE || !hasLookupQuery) return;
    let cancelled = false;
    void apiPost<{
      id: string;
      orderNumber: string;
      customerName: string;
      status: OrderStatus;
      paymentStatus: Order["paymentStatus"];
      fulfillmentStatus: Order["fulfillmentStatus"];
      shippingMethodName: string;
      shippingAddressSnapshot: Order["shippingAddressSnapshot"];
      subtotalCents: number;
      shippingCents: number;
      taxCents: number;
      discountCents: number;
      totalCents: number;
      createdAt: string;
      updatedAt: string;
      items: Order["items"];
      statusHistory: Order["statusHistory"];
      shipments: Shipment[];
    }>(
      "/v1/store/track",
      { orderNumber: urlOrder, email: urlEmail },
      { realm: "customer" }
    )
      .then((res) => {
        if (cancelled) return;
        const mappedOrder: Order = {
          id: res.id,
          orderNumber: res.orderNumber,
          customerId: "public",
          customerEmail: urlEmail,
          customerName: res.customerName,
          status: res.status,
          paymentStatus: res.paymentStatus,
          fulfillmentStatus: res.fulfillmentStatus,
          shippingAddressSnapshot: res.shippingAddressSnapshot,
          shippingMethodId: "",
          shippingMethodName: res.shippingMethodName,
          subtotalCents: res.subtotalCents,
          shippingCents: res.shippingCents,
          taxCents: res.taxCents,
          discountCents: res.discountCents,
          totalCents: res.totalCents,
          items: res.items,
          statusHistory: res.statusHistory,
          createdAt: res.createdAt,
          updatedAt: res.updatedAt,
        };
        setApiTrackedState({
          key: urlKey,
          result: { order: mappedOrder, shipments: res.shipments },
        });
      })
      .catch(() => {
        if (!cancelled) {
          setApiTrackedState({ key: urlKey, result: null });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [hasLookupQuery, urlOrder, urlEmail, urlKey]);

  const trackedResult = IS_API_MODE
    ? apiTrackedState.key === urlKey
      ? apiTrackedState.result
      : null
    : mockTrackedResult;

  const applyLookup = (nextOrder: string, nextEmail: string) => {
    const cleanOrder = nextOrder.trim();
    const cleanEmail = nextEmail.trim();
    const params = new URLSearchParams();
    if (cleanOrder) params.set("order", cleanOrder);
    if (cleanEmail) params.set("email", cleanEmail);
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    applyLookup(orderInput, emailInput);
  };

  const activeStepIndex = trackedResult
    ? getLifecycleStepIndex(trackedResult.order.status)
    : -1;

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      {/* Lookup Card */}
      <section className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm sm:p-7">
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-zinc-900">
            Look up your order
          </h2>
          <p className="text-xs text-zinc-600">
            Enter your order number and the email address used at checkout.
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-12"
        >
          <div className="sm:col-span-4">
            <label htmlFor="track-order-number" className="sr-only">
              Order Number
            </label>
            <Input
              id="track-order-number"
              type="text"
              required
              value={orderInput}
              onChange={(e) =>
                setDraft({
                  key: urlKey,
                  order: e.target.value,
                  email: emailInput,
                })
              }
              placeholder="SM-100245"
              className="h-10 bg-white font-mono text-sm uppercase placeholder:normal-case"
            />
          </div>

          <div className="sm:col-span-5">
            <label htmlFor="track-email" className="sr-only">
              Email Address
            </label>
            <Input
              id="track-email"
              type="email"
              required
              value={emailInput}
              onChange={(e) =>
                setDraft({
                  key: urlKey,
                  order: orderInput,
                  email: e.target.value,
                })
              }
              placeholder="customer@example.com"
              className="h-10 bg-white text-sm"
            />
          </div>

          <div className="sm:col-span-3">
            <Button
              type="submit"
              className="h-10 w-full bg-indigo-600 text-white hover:bg-indigo-700"
            >
              <Search className="size-4" />
              <span>Track Order</span>
            </Button>
          </div>
        </form>

        {/* One-Click Sample Orders */}
        {sampleOrders.length > 0 ? (
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-zinc-100 pt-4">
            <span className="text-xs font-medium text-zinc-500">
              Try a sample order:
            </span>
            {sampleOrders.map((sample) => (
              <button
                key={sample.orderNumber}
                type="button"
                onClick={() => applyLookup(sample.orderNumber, sample.email)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                  urlOrder.toUpperCase() === sample.orderNumber.toUpperCase()
                    ? "border-indigo-600 bg-indigo-50 text-indigo-700"
                    : "border-zinc-200 bg-zinc-50 text-zinc-700 hover:border-zinc-300 hover:bg-zinc-100"
                )}
              >
                <span className="font-mono font-semibold">
                  {sample.orderNumber}
                </span>
                <span className="text-zinc-400">·</span>
                <span>{sample.label}</span>
              </button>
            ))}
          </div>
        ) : null}

        {/* Mismatch Inline Alert */}
        {hasLookupQuery && !trackedResult ? (
          <div
            role="alert"
            className="mt-5 flex items-start gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0 text-rose-600" />
            <div>
              <p className="font-medium">No matching order found</p>
              <p className="mt-0.5 text-xs text-rose-700">
                Verify that order{" "}
                <span className="font-mono font-semibold">{urlOrder}</span> and
                email <span className="font-medium">{urlEmail}</span> match your
                confirmation receipt.
              </p>
            </div>
          </div>
        ) : null}
      </section>

      {/* Tracking Results View */}
      {trackedResult ? (
        <div className="space-y-6">
          {/* Order Header & Lifecycle Progress */}
          <section className="space-y-6 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm sm:p-7">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <PackageCheck className="size-4 text-indigo-600" />
                  <h2 className="font-mono text-xl font-semibold tracking-tight text-zinc-900">
                    {trackedResult.order.orderNumber}
                  </h2>
                </div>
                <p className="text-xs text-zinc-500">
                  Placed on {formatDate(trackedResult.order.createdAt)} ·{" "}
                  {trackedResult.order.shippingMethodName}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={trackedResult.order.status} />
                <StatusBadge status={trackedResult.order.paymentStatus} />
                <StatusBadge status={trackedResult.order.fulfillmentStatus} />
              </div>
            </div>

            <Separator />

            {/* Horizontal Lifecycle Progress Bar or Alternate Banner */}
            {trackedResult.order.status === "cancelled" ||
            trackedResult.order.status === "on_hold" ? (
              <div
                className={cn(
                  "flex items-start gap-3 rounded-lg border px-4 py-3 text-sm",
                  trackedResult.order.status === "cancelled"
                    ? "border-rose-200 bg-rose-50 text-rose-800"
                    : "border-amber-200 bg-amber-50 text-amber-800"
                )}
              >
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                <div>
                  <p className="font-semibold">
                    Order is currently{" "}
                    {formatStatusLabel(trackedResult.order.status)}
                  </p>
                  <p className="mt-0.5 text-xs opacity-90">
                    {trackedResult.order.statusHistory.at(-1)?.note ??
                      "Contact ShopMate support if you need assistance."}
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-xs font-semibold tracking-wide text-zinc-500 uppercase">
                  Order Lifecycle
                </p>
                <div className="grid grid-cols-5 gap-2">
                  {LIFECYCLE_STEPS.map((step, index) => {
                    const completed = index <= activeStepIndex;
                    const isCurrent = index === activeStepIndex;
                    return (
                      <div key={step.key} className="space-y-2">
                        <div className="flex items-center gap-2">
                          <span
                            className={cn(
                              "flex size-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold transition-colors",
                              completed
                                ? "border-indigo-600 bg-indigo-600 text-white"
                                : "border-zinc-200 bg-zinc-50 text-zinc-400"
                            )}
                          >
                            {completed ? (
                              <Check className="size-3.5" />
                            ) : (
                              index + 1
                            )}
                          </span>
                          <div
                            className={cn(
                              "h-0.5 flex-1 rounded-full",
                              index < LIFECYCLE_STEPS.length - 1
                                ? index < activeStepIndex
                                  ? "bg-indigo-600"
                                  : "bg-zinc-200"
                                : "bg-transparent"
                            )}
                          />
                        </div>
                        <p
                          className={cn(
                            "text-xs",
                            isCurrent
                              ? "font-semibold text-indigo-600"
                              : completed
                                ? "font-medium text-zinc-900"
                                : "text-zinc-400"
                          )}
                        >
                          {step.label}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          {/* Shipments & Tracking Timeline */}
          <section className="space-y-4">
            <h3 className="text-base font-semibold text-zinc-900">
              Shipments &amp; Carrier Milestones (
              {trackedResult.shipments.length})
            </h3>

            {trackedResult.shipments.length === 0 ? (
              <div className="flex items-start gap-3.5 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-amber-200 bg-amber-50 text-amber-700">
                  <Clock className="size-5" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-zinc-900">
                    Preparing for fulfillment
                  </p>
                  <p className="text-xs leading-relaxed text-zinc-600">
                    Your order is queued at our regional US fulfillment center.
                    Carrier tracking numbers and live scan milestones will
                    appear here as soon as a label is printed.
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {trackedResult.shipments.map((shipment, idx) => (
                  <div
                    key={shipment.id}
                    className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge
                            variant="outline"
                            className="border-zinc-200 bg-zinc-50 font-mono text-xs font-semibold text-zinc-900"
                          >
                            <Truck className="size-3 text-indigo-600" />
                            {shipment.carrier}
                          </Badge>
                          <span className="font-mono text-sm font-semibold text-zinc-900">
                            {shipment.trackingNumber}
                          </span>
                          {trackedResult.shipments.length > 1 ? (
                            <span className="text-xs text-zinc-500">
                              (Package {idx + 1} of{" "}
                              {trackedResult.shipments.length})
                            </span>
                          ) : null}
                        </div>
                        {shipment.estimatedDeliveryAt ? (
                          <p className="text-xs text-zinc-500">
                            Estimated delivery:{" "}
                            {formatDate(shipment.estimatedDeliveryAt)}
                          </p>
                        ) : null}
                      </div>

                      <StatusBadge status={shipment.status} />
                    </div>

                    {/* Shipped Items */}
                    <div className="mt-4 flex flex-wrap gap-2">
                      {shipment.items.map((shipItem) => (
                        <span
                          key={shipItem.orderItemId}
                          className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-xs text-zinc-700"
                        >
                          <Package className="size-3 text-zinc-400" />
                          <span>
                            {shipItem.quantity}× {shipItem.productName}
                          </span>
                        </span>
                      ))}
                    </div>

                    <Separator className="my-5" />

                    {/* Vertical Chronological Timeline */}
                    <ol className="space-y-4">
                      {shipment.events.map((event, eventIndex) => {
                        const isLatest =
                          eventIndex === shipment.events.length - 1;
                        return (
                          <li key={event.id} className="relative flex gap-3.5">
                            <div className="flex flex-col items-center">
                              <span
                                className={cn(
                                  "mt-1 size-2.5 shrink-0 rounded-full",
                                  isLatest
                                    ? "bg-indigo-600 ring-4 ring-indigo-50"
                                    : "bg-zinc-300"
                                )}
                              />
                              {eventIndex < shipment.events.length - 1 ? (
                                <span className="mt-1 w-px flex-1 bg-zinc-200" />
                              ) : null}
                            </div>
                            <div className="min-w-0 flex-1 pb-1">
                              <div className="flex flex-wrap items-baseline justify-between gap-2">
                                <p
                                  className={cn(
                                    "text-sm",
                                    isLatest
                                      ? "font-semibold text-zinc-900"
                                      : "font-medium text-zinc-700"
                                  )}
                                >
                                  {event.description}
                                </p>
                                <span className="font-mono text-[11px] text-zinc-500">
                                  {formatEventTimestamp(event.occurredAt)}
                                </span>
                              </div>
                              <p className="mt-0.5 text-xs text-zinc-500">
                                {event.location} ·{" "}
                                {formatStatusLabel(event.status)}
                              </p>
                            </div>
                          </li>
                        );
                      })}
                    </ol>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Read-Only Order Items & Destination Summary */}
          <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm lg:col-span-8">
              <h3 className="text-sm font-semibold text-zinc-900">
                Order Items
              </h3>
              <div className="mt-4 divide-y divide-zinc-200">
                {trackedResult.order.items.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center gap-3.5 py-3 first:pt-0 last:pb-0"
                  >
                    <div className="relative size-12 shrink-0 overflow-hidden rounded-md border border-zinc-200 bg-zinc-50">
                      <Image
                        src={item.imageUrl}
                        alt={item.productName}
                        fill
                        sizes="48px"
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
                        <span className="font-mono">{item.quantity}</span>
                      </p>
                    </div>
                    <span className="font-mono text-sm font-semibold text-zinc-900">
                      {formatMoney(item.totalCents)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-4 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm lg:col-span-4">
              <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-zinc-700 uppercase">
                <MapPin className="size-3.5 text-indigo-600" />
                <span>Destination</span>
              </div>
              <div className="space-y-1 text-sm text-zinc-600">
                <p className="font-medium text-zinc-900">
                  {trackedResult.order.shippingAddressSnapshot.fullName}
                </p>
                <p>
                  {trackedResult.order.shippingAddressSnapshot.city},{" "}
                  {trackedResult.order.shippingAddressSnapshot.state}{" "}
                  <span className="font-mono">
                    {trackedResult.order.shippingAddressSnapshot.postalCode}
                  </span>
                </p>
              </div>
              <Separator />
              <div className="flex items-center justify-between text-sm">
                <span className="font-medium text-zinc-600">Order Total</span>
                <span className="font-mono text-base font-semibold text-zinc-900">
                  {formatMoney(trackedResult.order.totalCents)}
                </span>
              </div>
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
}
