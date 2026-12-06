"use client";

import { cn } from "cn";
import {
  ArrowLeft,
  ChevronRight,
  Clock,
  History,
  LifeBuoy,
  MapPin,
  Package,
  PackageSearch,
  RotateCcw,
  ShieldCheck,
  Truck,
  XCircle,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import * as React from "react";
import { toast } from "sonner";
import { StatusBadge } from "@/components/shared/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { useAuth } from "@/context/auth-context";
import { useOrders } from "@/context/orders-context";
import { PRODUCTS } from "@/data/mock-db";
import { canCustomerCancelOrder } from "@/lib/commerce-rules";
import { formatDate, formatMoney, formatStatusLabel } from "@/lib/format";

const CANCEL_REASONS = [
  "Changed my mind",
  "Ordered by mistake",
  "Found better timing",
  "Other",
] as const;

const timestampFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "UTC",
  timeZoneName: "short",
});

function formatTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return timestampFormatter.format(d);
}

interface OrderDetailClientProps {
  orderNumber: string;
}

export function OrderDetailClient({ orderNumber }: OrderDetailClientProps) {
  const { currentUser } = useAuth();
  const { getOrderByNumber, getShipmentsForOrder, cancelOrder } = useOrders();

  const [cancelDialogOpen, setCancelDialogOpen] = React.useState(false);
  const [cancelReasonPreset, setCancelReasonPreset] =
    React.useState<string>("Changed my mind");
  const [cancelNote, setCancelNote] = React.useState("");

  if (!currentUser) return null;

  const order = getOrderByNumber(orderNumber);
  const isAuthorized =
    Boolean(order) &&
    (order!.customerEmail.toLowerCase() === currentUser.email.toLowerCase() ||
      order!.customerId === currentUser.id);

  if (!order || !isAuthorized) {
    return (
      <div className="rounded-xl border border-zinc-200 bg-white p-10 text-center shadow-sm">
        <div className="mx-auto flex size-12 items-center justify-center rounded-full border border-zinc-200 bg-zinc-50 text-zinc-500">
          <PackageSearch className="size-5" />
        </div>
        <h1 className="mt-4 text-lg font-semibold text-zinc-900">
          Order not found
        </h1>
        <p className="mt-1.5 text-sm text-zinc-600">
          We couldn&apos;t find order{" "}
          <span className="font-mono font-semibold text-zinc-900">
            {orderNumber}
          </span>{" "}
          on your account.
        </p>
        <Button
          asChild
          variant="outline"
          className="mt-6 border-zinc-200"
        >
          <Link href="/account/orders">
            <ArrowLeft className="size-4" />
            <span>Back to Orders</span>
          </Link>
        </Button>
      </div>
    );
  }

  const shipments = getShipmentsForOrder(order.id);
  const canCancel = canCustomerCancelOrder(order.status);
  const canReturn = order.status === "delivered";
  const addr = order.shippingAddressSnapshot;

  const handleConfirmCancel = async (event: React.FormEvent) => {
    event.preventDefault();
    const combinedReason = cancelNote.trim()
      ? `${cancelReasonPreset} — ${cancelNote.trim()}`
      : cancelReasonPreset;

    const result = await cancelOrder(
      order.orderNumber,
      combinedReason,
      currentUser.fullName
    );
    if (!result.ok) {
      toast.error(result.error);
      return;
    }

    setCancelDialogOpen(false);
    setCancelNote("");
    toast.success(`Order ${order.orderNumber} cancelled`, {
      description:
        result.order.paymentStatus === "voided"
          ? "Order status updated to Cancelled and authorization voided."
          : "Order status updated to Cancelled.",
    });
  };

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
        <nav
          aria-label="Breadcrumb"
          className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-zinc-500"
        >
          <Link
            href="/account"
            className="transition-colors hover:text-zinc-900"
          >
            Account
          </Link>
          <ChevronRight className="size-3.5 text-zinc-400" />
          <Link
            href="/account/orders"
            className="transition-colors hover:text-zinc-900"
          >
            Orders
          </Link>
          <ChevronRight className="size-3.5 text-zinc-400" />
          <span className="font-mono text-zinc-900">{order.orderNumber}</span>
        </nav>

        <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="font-mono text-2xl font-semibold tracking-tight text-zinc-900">
                {order.orderNumber}
              </h1>
              <span className="text-xs text-zinc-500">
                Placed {formatDate(order.createdAt)}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={order.status} />
              <StatusBadge status={order.paymentStatus} />
              <StatusBadge status={order.fulfillmentStatus} />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {canCancel ? (
              <Dialog
                open={cancelDialogOpen}
                onOpenChange={setCancelDialogOpen}
              >
                <DialogTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    className="border-rose-200 bg-white text-rose-700 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-800"
                  >
                    <XCircle className="size-4" />
                    <span>Cancel Order</span>
                  </Button>
                </DialogTrigger>
                <DialogContent className="bg-white sm:max-w-md">
                  <DialogHeader>
                    <DialogTitle className="text-base font-semibold text-zinc-900">
                      Cancel Order {order.orderNumber}
                    </DialogTitle>
                    <DialogDescription className="text-xs text-zinc-500">
                      Because your order hasn&apos;t entered fulfillment yet, it
                      can be cancelled immediately.
                    </DialogDescription>
                  </DialogHeader>

                  <form onSubmit={handleConfirmCancel} className="space-y-4">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="cancel-reason"
                        className="text-xs font-medium text-zinc-700"
                      >
                        Reason for Cancellation
                      </label>
                      <Select
                        value={cancelReasonPreset}
                        onValueChange={setCancelReasonPreset}
                      >
                        <SelectTrigger
                          id="cancel-reason"
                          className="h-10 w-full bg-white"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="bg-white">
                          {CANCEL_REASONS.map((reason) => (
                            <SelectItem key={reason} value={reason}>
                              {reason}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="cancel-note"
                        className="text-xs font-medium text-zinc-700"
                      >
                        Optional Note
                      </label>
                      <textarea
                        id="cancel-note"
                        rows={3}
                        value={cancelNote}
                        onChange={(e) => setCancelNote(e.target.value)}
                        placeholder="Add any extra details..."
                        className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus-visible:border-indigo-600 focus-visible:ring-2 focus-visible:ring-indigo-600/20 focus-visible:outline-none"
                      />
                    </div>

                    <DialogFooter className="bg-transparent px-0 pt-2 pb-0">
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => setCancelDialogOpen(false)}
                      >
                        Keep Order
                      </Button>
                      <Button
                        type="submit"
                        className="bg-rose-600 text-white hover:bg-rose-700"
                      >
                        Confirm Cancellation
                      </Button>
                    </DialogFooter>
                  </form>
                </DialogContent>
              </Dialog>
            ) : null}

            {canReturn ? (
              <Button
                asChild
                variant="outline"
                className="border-indigo-200 bg-white text-indigo-700 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-800"
              >
                <Link
                  href={`/account/returns?startOrder=${encodeURIComponent(order.orderNumber)}`}
                >
                  <RotateCcw className="size-4" />
                  <span>Start a Return</span>
                </Link>
              </Button>
            ) : null}
          </div>
        </div>
      </div>

      {/* Main 2-Column Content */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* Left Column (lg:col-span-8) */}
        <div className="space-y-6 lg:col-span-8">
          {/* Items Ordered Card */}
          <section className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm">
            <div className="border-b border-zinc-200 px-6 py-4">
              <h2 className="text-base font-semibold text-zinc-900">
                Items Ordered ({order.items.length})
              </h2>
            </div>

            <div className="divide-y divide-zinc-200 px-6">
              {order.items.map((item) => {
                const productSlug =
                  PRODUCTS.find((p) => p.id === item.productId)?.slug ?? "";
                const href = productSlug ? `/p/${productSlug}` : "/search";
                return (
                  <div
                    key={item.id}
                    className="flex items-center gap-4 py-4"
                  >
                    <Link
                      href={href}
                      className="relative size-16 shrink-0 overflow-hidden rounded-lg border border-zinc-200 bg-zinc-100"
                    >
                      <Image
                        src={item.imageUrl}
                        alt={item.productName}
                        fill
                        sizes="64px"
                        className="object-cover"
                      />
                    </Link>

                    <div className="min-w-0 flex-1">
                      <Link
                        href={href}
                        className="block truncate text-sm font-semibold text-zinc-900 transition-colors hover:text-indigo-600"
                      >
                        {item.productName}
                      </Link>
                      <p className="mt-0.5 text-xs text-zinc-600">
                        {item.variantTitle} ·{" "}
                        <span className="font-mono text-zinc-500">
                          {item.sku}
                        </span>
                      </p>
                      <p className="mt-1 font-mono text-xs text-zinc-500">
                        {item.quantity} × {formatMoney(item.unitPriceCents)}
                      </p>
                    </div>

                    <span className="shrink-0 font-mono text-sm font-semibold text-zinc-900">
                      {formatMoney(item.totalCents)}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="space-y-2 border-t border-zinc-200 bg-zinc-50/70 px-6 py-4 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-zinc-600">Subtotal</span>
                <span className="font-mono text-zinc-900">
                  {formatMoney(order.subtotalCents)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-zinc-600">
                  Shipping ({order.shippingMethodName})
                </span>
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
          </section>

          {/* Shipments & Live Tracking Card */}
          <section className="space-y-4 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-zinc-900">
                Shipments &amp; Live Tracking
              </h2>
              <span className="font-mono text-xs text-zinc-500">
                {shipments.length}{" "}
                {shipments.length === 1 ? "shipment" : "shipments"}
              </span>
            </div>

            {shipments.length === 0 ? (
              <div className="flex items-start gap-3 rounded-lg border border-zinc-200 bg-zinc-50/70 p-4">
                <Clock className="mt-0.5 size-4 shrink-0 text-amber-600" />
                <div>
                  <p className="text-sm font-medium text-zinc-900">
                    {order.status === "cancelled"
                      ? "Order cancelled prior to shipment"
                      : "Preparing shipment"}
                  </p>
                  <p className="mt-0.5 text-xs text-zinc-600">
                    {order.status === "cancelled"
                      ? "No carrier labels were dispatched for this order."
                      : "Carrier tracking details will appear here once packed at our fulfillment hub."}
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {shipments.map((shipment, idx) => (
                  <div
                    key={shipment.id}
                    className="rounded-lg border border-zinc-200 p-4 sm:p-5"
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
                          {shipments.length > 1 ? (
                            <span className="text-xs text-zinc-500">
                              (Package {idx + 1} of {shipments.length})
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

                    <div className="mt-3 flex flex-wrap gap-2">
                      {shipment.items.map((shipItem) => (
                        <span
                          key={shipItem.orderItemId}
                          className="inline-flex items-center gap-1.5 rounded border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-xs text-zinc-700"
                        >
                          <Package className="size-3 text-zinc-400" />
                          <span>
                            {shipItem.quantity}× {shipItem.productName}
                          </span>
                        </span>
                      ))}
                    </div>

                    <Separator className="my-4" />

                    <ol className="space-y-3.5">
                      {shipment.events.map((event, eventIdx) => {
                        const isLatest =
                          eventIdx === shipment.events.length - 1;
                        return (
                          <li key={event.id} className="flex gap-3">
                            <div className="flex flex-col items-center">
                              <span
                                className={cn(
                                  "mt-1 size-2.5 shrink-0 rounded-full",
                                  isLatest
                                    ? "bg-indigo-600 ring-4 ring-indigo-50"
                                    : "bg-zinc-300"
                                )}
                              />
                              {eventIdx < shipment.events.length - 1 ? (
                                <span className="mt-1 w-px flex-1 bg-zinc-200" />
                              ) : null}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-baseline justify-between gap-2">
                                <p className="text-xs font-semibold text-zinc-900">
                                  {event.description}
                                </p>
                                <span className="font-mono text-[11px] text-zinc-500">
                                  {formatTimestamp(event.occurredAt)}
                                </span>
                              </div>
                              <p className="text-xs text-zinc-500">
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

          {/* Order Status History Timeline Card */}
          <section className="space-y-4 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
            <div className="flex items-center gap-2">
              <History className="size-4 text-indigo-600" />
              <h2 className="text-base font-semibold text-zinc-900">
                Order Status History
              </h2>
            </div>

            <ol className="space-y-4">
              {order.statusHistory.map((entry, idx) => (
                <li key={entry.id} className="flex gap-3">
                  <div className="flex flex-col items-center">
                    <span
                      className={cn(
                        "mt-1.5 size-2.5 shrink-0 rounded-full",
                        entry.status === "cancelled"
                          ? "bg-rose-600"
                          : idx === order.statusHistory.length - 1
                            ? "bg-indigo-600"
                            : "bg-zinc-300"
                      )}
                    />
                    {idx < order.statusHistory.length - 1 ? (
                      <span className="mt-1 w-px flex-1 bg-zinc-200" />
                    ) : null}
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        {entry.fromStatus && entry.toStatus ? (
                          <span className="font-mono text-xs font-semibold text-zinc-900">
                            {formatStatusLabel(entry.fromStatus)} →{" "}
                            {formatStatusLabel(entry.toStatus)}
                          </span>
                        ) : (
                          <StatusBadge status={entry.status} />
                        )}
                        <span className="text-xs text-zinc-500">
                          by {entry.actorName}
                        </span>
                      </div>
                      <span className="font-mono text-[11px] text-zinc-500">
                        {formatTimestamp(entry.createdAt)}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-600">{entry.note}</p>
                    {entry.reason ? (
                      <p className="text-xs text-zinc-500">
                        Reason: {entry.reason}
                      </p>
                    ) : null}
                  </div>
                </li>
              ))}
            </ol>
          </section>
        </div>

        {/* Right Column (lg:col-span-4) */}
        <aside className="space-y-6 lg:col-span-4">
          {/* Shipping Address Snapshot */}
          <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
            <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-zinc-700 uppercase">
              <MapPin className="size-3.5 text-indigo-600" />
              <span>Shipping Address Snapshot</span>
            </div>
            <div className="mt-3 space-y-0.5 text-sm text-zinc-600">
              <p className="font-medium text-zinc-900">{addr.fullName}</p>
              <p>{addr.line1}</p>
              {addr.line2 ? <p>{addr.line2}</p> : null}
              <p>
                {addr.city}, {addr.state}{" "}
                <span className="font-mono">{addr.postalCode}</span>
              </p>
              <p className="pt-1 font-mono text-xs text-zinc-500">
                {addr.phone}
              </p>
            </div>
          </div>

          {/* Payment Summary Card */}
          <div className="space-y-3 rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
            <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-zinc-700 uppercase">
              <ShieldCheck className="size-3.5 text-indigo-600" />
              <span>Payment Summary</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-xs text-zinc-600">Simulated Status</span>
              <StatusBadge status={order.paymentStatus} />
            </div>
            <p className="text-xs leading-relaxed text-zinc-500">
              ShopMate v1 simulates payment states without external card
              processing or real charges.
            </p>
          </div>

          {/* Need Help Card */}
          <div className="space-y-3 rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
            <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-zinc-700 uppercase">
              <LifeBuoy className="size-3.5 text-indigo-600" />
              <span>Need Help?</span>
            </div>
            <p className="text-xs text-zinc-600">
              Share a public tracking link or contact our support team about
              this order.
            </p>
            <div className="space-y-2 pt-1">
              <Button
                asChild
                variant="outline"
                size="sm"
                className="w-full justify-start border-zinc-200"
              >
                <Link
                  href={`/track?order=${encodeURIComponent(order.orderNumber)}&email=${encodeURIComponent(order.customerEmail)}`}
                >
                  <PackageSearch className="size-3.5 text-indigo-600" />
                  <span>Track Publicly</span>
                </Link>
              </Button>
              <Button
                asChild
                variant="outline"
                size="sm"
                className="w-full justify-start border-zinc-200"
              >
                <Link href="/account/tickets">
                  <LifeBuoy className="size-3.5 text-indigo-600" />
                  <span>Open Support Ticket</span>
                </Link>
              </Button>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
