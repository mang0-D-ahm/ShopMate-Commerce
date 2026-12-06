"use client";

import { cn } from "cn";
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  Lock,
  MessageSquarePlus,
  Package,
  Play,
  Plus,
  Send,
  Truck,
} from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { toast } from "sonner";
import { CreateShipmentDialog } from "@/components/admin/create-shipment-dialog";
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
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/context/auth-context";
import { useInventory } from "@/context/inventory-context";
import { useOrders } from "@/context/orders-context";
import {
  ALLOWED_ORDER_TRANSITIONS,
  canAddOrderNotes,
  canCancelEligibleOrdersAdmin,
  canTransitionOrdersAndShipments,
  canUpdateSimulatedPayments,
  maskEmail,
  maskPhone,
  shouldMaskCustomerPii,
} from "@/lib/commerce-rules";
import { formatDate, formatMoney, formatStatusLabel } from "@/lib/format";
import {
  ALL_SHIPMENT_STATUSES,
  DEFAULT_SHIPMENT_DESCRIPTIONS,
  getNextShipmentStep,
} from "@/lib/simulated-carrier";
import type { OrderStatus, PaymentStatus, Shipment, ShipmentStatus } from "@/types/commerce";

const ALL_PAYMENT_STATUSES: PaymentStatus[] = [
  "unpaid",
  "pending",
  "authorized",
  "paid",
  "failed",
  "partially_refunded",
  "refunded",
  "voided",
];

export function AdminOrderDetailSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-28 w-full rounded-xl" />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-8">
          <Skeleton className="h-72 rounded-xl" />
          <Skeleton className="h-64 rounded-xl" />
        </div>
        <div className="space-y-6 lg:col-span-4">
          <Skeleton className="h-48 rounded-xl" />
          <Skeleton className="h-48 rounded-xl" />
        </div>
      </div>
    </div>
  );
}

export function AdminOrderDetailClient({
  orderNumber,
}: {
  orderNumber: string;
}) {
  const { currentUser } = useAuth();
  const { warehouses } = useInventory();
  const {
    getOrderByNumber,
    getShipmentsForOrder,
    transitionOrderStatus,
    updateSimulatedPaymentStatus,
    addOrderNote,
    addShipmentTrackingEvent,
  } = useOrders();

  const order = getOrderByNumber(orderNumber);
  const orderShipments = React.useMemo(
    () => (order ? getShipmentsForOrder(order.id) : []),
    [order, getShipmentsForOrder]
  );

  const [transitionReason, setTransitionReason] = React.useState("");
  const [selectedPaymentDraft, setSelectedPaymentDraft] =
    React.useState<PaymentStatus | null>(null);
  const [paymentReason, setPaymentReason] = React.useState("");
  const [noteBody, setNoteBody] = React.useState("");
  const [shipmentDialogOpen, setShipmentDialogOpen] = React.useState(false);

  // Add Tracking Event Dialog state
  const [eventShipment, setEventShipment] = React.useState<Shipment | null>(
    null
  );
  const [eventStatus, setEventStatus] =
    React.useState<ShipmentStatus>("in_transit");
  const [eventLocation, setEventLocation] = React.useState("");
  const [eventDescription, setEventDescription] = React.useState("");

  if (!order) {
    return (
      <div className="rounded-xl border border-zinc-200 bg-white p-12 text-center shadow-sm">
        <h1 className="text-xl font-semibold text-zinc-900">
          Order not found
        </h1>
        <p className="mt-2 text-sm text-zinc-600">
          Order{" "}
          <span className="font-mono font-semibold text-zinc-900">
            {orderNumber}
          </span>{" "}
          could not be located.
        </p>
        <Button
          asChild
          variant="outline"
          className="mt-6 border-zinc-200 text-zinc-700"
        >
          <Link href="/admin/orders">
            <ArrowLeft className="size-4" />
            <span>Back to Orders</span>
          </Link>
        </Button>
      </div>
    );
  }

  const activeRole = currentUser?.staffRole;
  const actorName = currentUser?.fullName ?? "Staff Operator";
  const maskPii = shouldMaskCustomerPii(activeRole);
  const canShip = canTransitionOrdersAndShipments(activeRole);
  const canCancel = canCancelEligibleOrdersAdmin(activeRole);
  const canUpdatePayment = canUpdateSimulatedPayments(activeRole);
  const canNote = canAddOrderNotes(activeRole);
  const selectedPayment = selectedPaymentDraft ?? order.paymentStatus;

  const allowedNextStatuses = ALLOWED_ORDER_TRANSITIONS[order.status];
  const hasUnshippedItems =
    order.status !== "cancelled" &&
    order.items.some((item) => item.quantity - item.fulfilledQuantity > 0);

  const canTriggerStatus = (nextStatus: OrderStatus) => {
    if (canShip) return true;
    if (
      canCancel &&
      nextStatus === "cancelled" &&
      (order.status === "pending" || order.status === "confirmed")
    ) {
      return true;
    }
    return false;
  };

  const handleTransition = async (nextStatus: OrderStatus) => {
    const res = await transitionOrderStatus(order.orderNumber, nextStatus, {
      actorName,
      actorId: currentUser?.id,
      reason: transitionReason.trim() || undefined,
    });
    if (res.ok) {
      setTransitionReason("");
      toast.success(
        `Order ${order.orderNumber} moved to ${formatStatusLabel(nextStatus)}`
      );
    } else {
      toast.error(res.error);
    }
  };

  const handlePaymentUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await updateSimulatedPaymentStatus(
      order.orderNumber,
      selectedPayment,
      {
        actorName,
        reason: paymentReason.trim() || undefined,
      }
    );
    if (res.ok) {
      setPaymentReason("");
      setSelectedPaymentDraft(null);
      toast.success(
        `Simulated payment updated to ${formatStatusLabel(selectedPayment)}`
      );
    } else {
      toast.error(res.error);
    }
  };

  const handleNoteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await addOrderNote(order.orderNumber, {
      actorName,
      body: noteBody,
    });
    if (res.ok) {
      setNoteBody("");
      toast.success("Internal staff note added");
    } else {
      toast.error(res.error);
    }
  };

  const handleSimulateNextTracking = async (shipment: Shipment) => {
    const wh = warehouses.find((w) => w.id === shipment.warehouseId);
    const origin = wh ? `${wh.city}, ${wh.state}` : "Origin Hub";
    const dest = `${order.shippingAddressSnapshot.city}, ${order.shippingAddressSnapshot.state}`;
    const step = getNextShipmentStep(
      shipment.status,
      shipment.carrier,
      origin,
      dest
    );
    if (!step) {
      toast.info("Shipment is already in a terminal delivery status.");
      return;
    }

    const res = await addShipmentTrackingEvent(order.orderNumber, shipment.id, {
      status: step.nextStatus,
      location: step.location,
      description: step.description,
      actorName,
    });
    if (res.ok) {
      toast.success(
        `${shipment.trackingNumber} → ${formatStatusLabel(step.nextStatus)}`
      );
    } else {
      toast.error(res.error);
    }
  };

  const openCustomEventDialog = (shipment: Shipment) => {
    setEventShipment(shipment);
    setEventStatus("in_transit");
    setEventLocation(
      `${order.shippingAddressSnapshot.city}, ${order.shippingAddressSnapshot.state}`
    );
    setEventDescription(DEFAULT_SHIPMENT_DESCRIPTIONS.in_transit);
  };

  const handleCustomEventSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eventShipment) return;
    const res = await addShipmentTrackingEvent(
      order.orderNumber,
      eventShipment.id,
      {
        status: eventStatus,
        location: eventLocation,
        description: eventDescription,
        actorName,
      }
    );
    if (res.ok) {
      toast.success(
        `Logged ${formatStatusLabel(eventStatus)} on ${eventShipment.trackingNumber}`
      );
      setEventShipment(null);
    } else {
      toast.error(res.error);
    }
  };

  return (
    <div className="space-y-6">
      {!canShip ? (
        <div className="flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <Eye className="size-4 shrink-0 text-amber-700" />
          <span>
            <strong>
              {activeRole === "support"
                ? "Support Order Scope:"
                : "Read-Only Order View:"}
            </strong>{" "}
            {activeRole === "support"
              ? "You can add internal notes and cancel eligible orders; fulfillment dispatch requires Fulfillment or Manager role."
              : "Fulfillment and payment modifications are disabled for your current staff role."}
          </span>
        </div>
      ) : null}

      {/* Top Breadcrumb & Header */}
      <div className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
        <div className="flex items-center gap-2 text-xs text-zinc-500">
          <Link href="/admin" className="hover:text-zinc-900">
            Admin
          </Link>
          <span>/</span>
          <Link href="/admin/orders" className="hover:text-zinc-900">
            Orders
          </Link>
          <span>/</span>
          <span className="font-mono font-medium text-zinc-800">
            {order.orderNumber}
          </span>
        </div>

        <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="font-mono text-2xl font-semibold tracking-tight text-zinc-900">
                {order.orderNumber}
              </h1>
              <StatusBadge status={order.status} />
              <StatusBadge status={order.paymentStatus} />
              <StatusBadge status={order.fulfillmentStatus} />
            </div>
            <p className="text-xs text-zinc-500">
              Placed on {formatDate(order.createdAt)} · Last updated{" "}
              {formatDate(order.updatedAt)} · {order.shippingMethodName}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canShip && hasUnshippedItems ? (
              <Button
                type="button"
                size="sm"
                onClick={() => setShipmentDialogOpen(true)}
                className="bg-indigo-600 text-xs text-white hover:bg-indigo-700"
              >
                <Truck className="size-3.5" />
                <span>+ Create Shipment</span>
              </Button>
            ) : null}
          </div>
        </div>
      </div>

      {/* 2-Column Workspace */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Column (8 cols) */}
        <div className="space-y-6 lg:col-span-8">
          {/* Order Items & Fulfillment Progress */}
          <section className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm">
            <div className="flex items-center justify-between border-b border-zinc-200 px-6 py-4">
              <div className="flex items-center gap-2">
                <Package className="size-4 text-zinc-500" />
                <h2 className="text-base font-semibold text-zinc-900">
                  Order Items &amp; Fulfillment Progress
                </h2>
              </div>
              <StatusBadge status={order.fulfillmentStatus} />
            </div>

            <div className="divide-y divide-zinc-200">
              {order.items.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-4 px-6 py-4 text-sm"
                >
                  <div className="flex min-w-0 items-center gap-3.5">
                    <div className="size-12 shrink-0 overflow-hidden rounded-md border border-zinc-200 bg-zinc-100">
                      {item.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={item.imageUrl}
                          alt={item.productName}
                          className="size-full object-cover"
                        />
                      ) : null}
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <p className="truncate font-medium text-zinc-900">
                        {item.productName}
                      </p>
                      <p className="text-xs text-zinc-500">
                        {item.variantTitle} ·{" "}
                        <span className="font-mono text-zinc-700">
                          {item.sku}
                        </span>
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-6">
                    <div className="text-right text-xs">
                      <p className="text-zinc-500">Shipped / Ordered</p>
                      <p
                        className={cn(
                          "font-mono font-semibold",
                          item.fulfilledQuantity >= item.quantity
                            ? "text-emerald-700"
                            : "text-amber-700"
                        )}
                      >
                        {item.fulfilledQuantity} / {item.quantity}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-mono text-xs text-zinc-500">
                        {formatMoney(item.unitPriceCents)} × {item.quantity}
                      </p>
                      <p className="font-mono text-sm font-semibold text-zinc-900">
                        {formatMoney(item.totalCents)}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="space-y-1.5 border-t border-zinc-200 bg-zinc-50/70 px-6 py-4 text-xs">
              <div className="flex justify-between text-zinc-600">
                <span>Subtotal</span>
                <span className="font-mono">
                  {formatMoney(order.subtotalCents)}
                </span>
              </div>
              <div className="flex justify-between text-zinc-600">
                <span>Shipping ({order.shippingMethodName})</span>
                <span className="font-mono">
                  {formatMoney(order.shippingCents)}
                </span>
              </div>
              <div className="flex justify-between text-zinc-600">
                <span>Tax (Simulated)</span>
                <span className="font-mono">{formatMoney(order.taxCents)}</span>
              </div>
              <div className="flex justify-between text-zinc-600">
                <span>Discount</span>
                <span className="font-mono">
                  {formatMoney(order.discountCents)}
                </span>
              </div>
              <div className="flex justify-between border-t border-zinc-200 pt-2 text-sm font-semibold text-zinc-900">
                <span>Total (Simulated USD)</span>
                <span className="font-mono">
                  {formatMoney(order.totalCents)}
                </span>
              </div>
            </div>
          </section>

          {/* Shipments & Partial Fulfillment */}
          <section className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 px-6 py-4">
              <div className="flex items-center gap-2">
                <Truck className="size-4 text-indigo-600" />
                <h2 className="text-base font-semibold text-zinc-900">
                  Shipments &amp; Partial Fulfillment ({orderShipments.length})
                </h2>
              </div>

              {canShip && hasUnshippedItems ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setShipmentDialogOpen(true)}
                  className="border-zinc-200 text-xs text-zinc-700"
                >
                  <Plus className="size-3.5" />
                  <span>Create Shipment</span>
                </Button>
              ) : null}
            </div>

            {orderShipments.length === 0 ? (
              <div className="px-6 py-10 text-center text-sm text-zinc-500">
                No shipments dispatched yet for this order.
              </div>
            ) : (
              <div className="divide-y divide-zinc-200">
                {orderShipments.map((shipment) => {
                  const wh = warehouses.find(
                    (w) => w.id === shipment.warehouseId
                  );
                  const canAdvance =
                    canShip &&
                    shipment.status !== "delivered" &&
                    shipment.status !== "returned_to_sender";

                  return (
                    <div key={shipment.id} className="space-y-4 p-6">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge
                              variant="outline"
                              className="border-zinc-200 bg-zinc-50 font-semibold text-zinc-800"
                            >
                              {shipment.carrier}
                            </Badge>
                            <span className="font-mono text-sm font-semibold text-zinc-900">
                              {shipment.trackingNumber}
                            </span>
                            <StatusBadge status={shipment.status} />
                          </div>
                          <p className="text-xs text-zinc-500">
                            Hub: {wh ? `${wh.code} (${wh.city}, ${wh.state})` : shipment.warehouseId}{" "}
                            · Items:{" "}
                            {shipment.items
                              .map((i) => `${i.sku} ×${i.quantity}`)
                              .join(", ")}
                          </p>
                        </div>

                        {canShip ? (
                          <div className="flex flex-wrap items-center gap-2">
                            {canAdvance ? (
                              <Button
                                type="button"
                                variant="outline"
                                size="xs"
                                onClick={() =>
                                  handleSimulateNextTracking(shipment)
                                }
                                className="border-indigo-200 bg-indigo-50 text-xs text-indigo-700 hover:bg-indigo-100"
                              >
                                <Play className="size-3" />
                                <span>Simulate Next Tracking Step</span>
                              </Button>
                            ) : null}
                            <Button
                              type="button"
                              variant="outline"
                              size="xs"
                              onClick={() => openCustomEventDialog(shipment)}
                              className="border-zinc-200 text-xs text-zinc-700"
                            >
                              Add Event
                            </Button>
                          </div>
                        ) : null}
                      </div>

                      <div className="space-y-2 rounded-lg border border-zinc-200 bg-zinc-50/70 p-3.5">
                        {[...shipment.events].reverse().map((ev) => (
                          <div
                            key={ev.id}
                            className="flex flex-wrap items-start justify-between gap-2 text-xs"
                          >
                            <div className="space-y-0.5">
                              <span className="font-semibold text-zinc-900">
                                {formatStatusLabel(ev.status)}
                              </span>{" "}
                              <span className="text-zinc-600">
                                — {ev.description}
                              </span>
                              <p className="text-[11px] text-zinc-500">
                                {ev.location}
                              </p>
                            </div>
                            <span className="text-[11px] text-zinc-500">
                              {formatDate(ev.occurredAt)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Status History & Internal Staff Notes Tabs */}
          <section className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm">
            <Tabs defaultValue="history" className="gap-0">
              <div className="border-b border-zinc-200 px-6 py-3.5">
                <TabsList className="bg-zinc-100 p-0.5">
                  <TabsTrigger value="history" className="text-xs">
                    Status History ({order.statusHistory.length})
                  </TabsTrigger>
                  <TabsTrigger value="notes" className="text-xs">
                    Internal Staff Notes ({(order.internalNotes ?? []).length})
                  </TabsTrigger>
                </TabsList>
              </div>

              <TabsContent value="history" className="p-6">
                <div className="space-y-4">
                  {[...order.statusHistory].reverse().map((entry) => (
                    <div
                      key={entry.id}
                      className="flex flex-wrap items-start justify-between gap-2 border-l-2 border-indigo-200 pl-4 text-sm"
                    >
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <StatusBadge status={entry.status} />
                          <span className="text-xs font-medium text-zinc-700">
                            {entry.actorName}
                          </span>
                        </div>
                        <p className="text-xs text-zinc-600">{entry.note}</p>
                      </div>
                      <span className="text-xs text-zinc-500">
                        {formatDate(entry.createdAt)}
                      </span>
                    </div>
                  ))}
                </div>
              </TabsContent>

              <TabsContent value="notes" className="space-y-4 p-6">
                {canNote ? (
                  <form onSubmit={handleNoteSubmit} className="space-y-2.5">
                    <textarea
                      rows={2}
                      value={noteBody}
                      onChange={(e) => setNoteBody(e.target.value)}
                      placeholder="Add an internal note visible only to ShopMate staff..."
                      className="w-full rounded-md border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/20 focus:outline-none"
                    />
                    <div className="flex justify-end">
                      <Button
                        type="submit"
                        size="sm"
                        disabled={!noteBody.trim()}
                        className="bg-indigo-600 text-xs text-white hover:bg-indigo-700"
                      >
                        <MessageSquarePlus className="size-3.5" />
                        <span>Save Internal Note</span>
                      </Button>
                    </div>
                  </form>
                ) : (
                  <p className="flex items-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 text-xs text-zinc-600">
                    <Lock className="size-3.5" />
                    <span>
                      Adding internal staff notes requires Support, Store
                      Manager, or Super Admin access.
                    </span>
                  </p>
                )}

                {(order.internalNotes ?? []).length === 0 ? (
                  <p className="py-4 text-center text-xs text-zinc-500">
                    No internal staff notes added yet.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {(order.internalNotes ?? []).map((note) => (
                      <div
                        key={note.id}
                        className="rounded-lg border border-amber-200/80 bg-amber-50/50 p-3.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2 font-medium text-amber-950">
                          <span>{note.actorName}</span>
                          <span className="text-amber-800/80">
                            {formatDate(note.createdAt)}
                          </span>
                        </div>
                        <p className="mt-1 text-amber-900/90">{note.body}</p>
                      </div>
                    ))}
                  </div>
                )}
              </TabsContent>
            </Tabs>
          </section>
        </div>

        {/* Right Controls Sidebar (4 cols) */}
        <aside className="space-y-6 lg:col-span-4">
          {/* Order State Machine Controls */}
          <section className="space-y-4 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
            <div>
              <h2 className="text-base font-semibold text-zinc-900">
                Order State Machine
              </h2>
              <p className="mt-0.5 text-xs text-zinc-500">
                Current:{" "}
                <strong className="text-zinc-800">
                  {formatStatusLabel(order.status)}
                </strong>
                . Only valid lifecycle transitions are unlocked.
              </p>
            </div>

            {allowedNextStatuses.length === 0 ? (
              <div className="flex items-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 text-xs text-zinc-600">
                <CheckCircle2 className="size-4 text-emerald-600" />
                <span>
                  Order is in terminal state ({formatStatusLabel(order.status)}
                  ).
                </span>
              </div>
            ) : (
              <div className="space-y-3">
                <Input
                  disabled={!canShip && !canCancel}
                  value={transitionReason}
                  onChange={(e) => setTransitionReason(e.target.value)}
                  placeholder="Optional transition reason / audit note"
                  className="h-9 text-xs"
                />
                <div className="flex flex-wrap gap-2">
                  {allowedNextStatuses.map((nextSt) => {
                    const permitted = canTriggerStatus(nextSt);
                    const isCancel = nextSt === "cancelled";
                    return (
                      <Button
                        key={nextSt}
                        type="button"
                        size="sm"
                        disabled={!permitted}
                        variant={isCancel ? "destructive" : "outline"}
                        onClick={() => handleTransition(nextSt)}
                        className={
                          isCancel
                            ? "text-xs"
                            : "border-zinc-200 text-xs text-zinc-800 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700"
                        }
                      >
                        Move to {formatStatusLabel(nextSt)}
                      </Button>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          {/* Simulated Payment Controls */}
          <section className="space-y-4 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-zinc-900">
                Simulated Payment
              </h2>
              <StatusBadge status={order.paymentStatus} />
            </div>

            <p className="text-xs text-zinc-500">
              Simulated v1 — no live payment gateway or real money movement.
            </p>

            <form onSubmit={handlePaymentUpdate} className="space-y-3">
              <Select
                disabled={!canUpdatePayment}
                value={selectedPayment}
                onValueChange={(val) =>
                  setSelectedPaymentDraft(val as PaymentStatus)
                }
              >
                <SelectTrigger className="h-9 w-full bg-white text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ALL_PAYMENT_STATUSES.map((st) => (
                    <SelectItem key={st} value={st}>
                      {formatStatusLabel(st)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Input
                disabled={!canUpdatePayment}
                value={paymentReason}
                onChange={(e) => setPaymentReason(e.target.value)}
                placeholder="Payment audit reason (optional)"
                className="h-9 text-xs"
              />

              <Button
                type="submit"
                size="sm"
                disabled={
                  !canUpdatePayment || selectedPayment === order.paymentStatus
                }
                className="w-full bg-indigo-600 text-xs text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                Update Payment Status
              </Button>
            </form>
          </section>

          {/* Customer & Shipping Snapshot */}
          <section className="space-y-3 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
            <h2 className="text-base font-semibold text-zinc-900">
              Customer &amp; Shipping Snapshot
            </h2>
            <div className="space-y-1 text-xs text-zinc-600">
              <p className="text-sm font-semibold text-zinc-900">
                {order.customerName}
              </p>
              <p>
                {maskPii
                  ? maskEmail(order.customerEmail)
                  : order.customerEmail}
              </p>
              <p className="pt-2 font-medium text-zinc-800">
                Shipping Destination
              </p>
              <p>
                {maskPii
                  ? "Street Address Masked (Analyst)"
                  : order.shippingAddressSnapshot.line1}
              </p>
              {!maskPii && order.shippingAddressSnapshot.line2 ? (
                <p>{order.shippingAddressSnapshot.line2}</p>
              ) : null}
              <p>
                {order.shippingAddressSnapshot.city},{" "}
                {order.shippingAddressSnapshot.state}{" "}
                <span className="font-mono">
                  {order.shippingAddressSnapshot.postalCode}
                </span>
              </p>
              <p>
                {maskPii
                  ? maskPhone(order.shippingAddressSnapshot.phone)
                  : order.shippingAddressSnapshot.phone}
              </p>
            </div>
          </section>
        </aside>
      </div>

      {/* Partial/Full Create Shipment Dialog */}
      <CreateShipmentDialog
        open={shipmentDialogOpen}
        onOpenChange={setShipmentDialogOpen}
        preselectedOrderNumber={order.orderNumber}
      />

      {/* Add Custom Tracking Event Dialog */}
      <Dialog
        open={Boolean(eventShipment)}
        onOpenChange={(open) => {
          if (!open) setEventShipment(null);
        }}
      >
        <DialogContent className="p-6 sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold text-zinc-900">
              Log Shipment Tracking Event
            </DialogTitle>
            <DialogDescription className="text-xs text-zinc-500">
              Tracking:{" "}
              <span className="font-mono font-semibold text-zinc-800">
                {eventShipment?.trackingNumber}
              </span>
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCustomEventSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700">
                Shipment Status
              </label>
              <Select
                value={eventStatus}
                onValueChange={(val) => {
                  const st = val as ShipmentStatus;
                  setEventStatus(st);
                  setEventDescription(DEFAULT_SHIPMENT_DESCRIPTIONS[st]);
                }}
              >
                <SelectTrigger className="w-full bg-white text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ALL_SHIPMENT_STATUSES.map((st) => (
                    <SelectItem key={st} value={st}>
                      {formatStatusLabel(st)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700">
                Location
              </label>
              <Input
                value={eventLocation}
                onChange={(e) => setEventLocation(e.target.value)}
                placeholder="Newark, NJ Hub"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700">
                Event Description
              </label>
              <Input
                value={eventDescription}
                onChange={(e) => setEventDescription(e.target.value)}
              />
            </div>

            <DialogFooter className="mt-2 bg-zinc-50 px-6 py-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setEventShipment(null)}
                className="border-zinc-200"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                className="bg-indigo-600 text-white hover:bg-indigo-700"
              >
                <Send className="size-3.5" />
                <span>Append Event</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
