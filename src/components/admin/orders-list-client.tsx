"use client";

import { ArrowRight, Eye, Search, ShoppingCart, X } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import * as React from "react";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useAuth } from "@/context/auth-context";
import { useOrders } from "@/context/orders-context";
import {
  canTransitionOrdersAndShipments,
  maskEmail,
  shouldMaskCustomerPii,
} from "@/lib/commerce-rules";
import { formatDate, formatMoney, formatStatusLabel } from "@/lib/format";
import type {
  FulfillmentStatus,
  OrderStatus,
  PaymentStatus,
} from "@/types/commerce";

const ORDER_STATUSES: OrderStatus[] = [
  "pending",
  "confirmed",
  "processing",
  "partially_shipped",
  "shipped",
  "delivered",
  "completed",
  "on_hold",
  "cancelled",
];

const PAYMENT_STATUSES: PaymentStatus[] = [
  "unpaid",
  "pending",
  "authorized",
  "paid",
  "failed",
  "partially_refunded",
  "refunded",
  "voided",
];

const FULFILLMENT_STATUSES: FulfillmentStatus[] = [
  "unfulfilled",
  "partially_fulfilled",
  "fulfilled",
  "partially_returned",
  "returned",
];

export function AdminOrdersListSkeleton() {
  return (
    <div className="space-y-5">
      <Skeleton className="h-24 w-full rounded-xl" />
      <Skeleton className="h-14 w-full rounded-xl" />
      <Skeleton className="h-96 w-full rounded-xl" />
    </div>
  );
}

export function AdminOrdersListClient() {
  const searchParams = useSearchParams();
  const initialQuery = searchParams.get("q") ?? "";

  const { currentUser } = useAuth();
  const { orders } = useOrders();

  const [searchQuery, setSearchQuery] = React.useState(initialQuery);
  const [orderStatus, setOrderStatus] = React.useState("all");
  const [paymentStatus, setPaymentStatus] = React.useState("all");
  const [fulfillmentStatus, setFulfillmentStatus] = React.useState("all");

  const activeRole = currentUser?.staffRole;
  const maskPii = shouldMaskCustomerPii(activeRole);
  const canMutateOrders = canTransitionOrdersAndShipments(activeRole);

  const filteredOrders = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orders.filter((order) => {
      if (orderStatus !== "all" && order.status !== orderStatus) return false;
      if (paymentStatus !== "all" && order.paymentStatus !== paymentStatus) {
        return false;
      }
      if (
        fulfillmentStatus !== "all" &&
        order.fulfillmentStatus !== fulfillmentStatus
      ) {
        return false;
      }
      if (q) {
        const haystack = `${order.orderNumber} ${order.customerName} ${maskPii ? "" : order.customerEmail}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [orders, orderStatus, paymentStatus, fulfillmentStatus, searchQuery, maskPii]);

  const resetFilters = () => {
    setSearchQuery("");
    setOrderStatus("all");
    setPaymentStatus("all");
    setFulfillmentStatus("all");
  };

  return (
    <div className="space-y-5">
      {!canMutateOrders ? (
        <div className="flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <Eye className="size-4 shrink-0 text-amber-700" />
          <span>
            <strong>
              {activeRole === "support"
                ? "Support Scope:"
                : "Read-Only Orders View:"}
            </strong>{" "}
            {activeRole === "support"
              ? "You can inspect orders, add internal notes, and cancel eligible pending/confirmed orders."
              : maskPii
                ? "Analyst mode masks customer emails/phones and restricts order mutations."
                : "Fulfillment & payment updates require Fulfillment, Store Manager, or Super Admin permissions."}
          </span>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
            Orders
          </h1>
          <p className="text-sm text-zinc-600">
            Manage{" "}
            <strong className="font-mono text-zinc-900">{orders.length}</strong>{" "}
            orders, track payment states, and dispatch multi-warehouse
            shipments.
          </p>
        </div>
        <Button
          asChild
          variant="outline"
          size="sm"
          className="border-zinc-200 text-xs text-zinc-700"
        >
          <Link href="/admin/shipments">
            <span>Shipments Directory</span>
            <ArrowRight className="size-3.5" />
          </Link>
        </Button>
      </div>

      {/* Compact h-9 Filter Toolbar */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-zinc-200 bg-white p-4 shadow-sm md:grid-cols-12">
        <div className="relative md:col-span-4">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search SM-XXXXXX or customer..."
            className="h-9 pl-9 pr-8 text-sm"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label="Clear search"
              className="absolute top-1/2 right-2.5 -translate-y-1/2 text-zinc-400 hover:text-zinc-700"
            >
              <X className="size-3.5" />
            </button>
          ) : null}
        </div>

        <div className="md:col-span-3">
          <Select value={orderStatus} onValueChange={setOrderStatus}>
            <SelectTrigger className="h-9 w-full bg-white text-xs">
              <SelectValue placeholder="Order Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Order Statuses</SelectItem>
              {ORDER_STATUSES.map((st) => (
                <SelectItem key={st} value={st}>
                  {formatStatusLabel(st)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="md:col-span-2">
          <Select value={paymentStatus} onValueChange={setPaymentStatus}>
            <SelectTrigger className="h-9 w-full bg-white text-xs">
              <SelectValue placeholder="Payment" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Payments</SelectItem>
              {PAYMENT_STATUSES.map((st) => (
                <SelectItem key={st} value={st}>
                  {formatStatusLabel(st)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="md:col-span-3">
          <Select
            value={fulfillmentStatus}
            onValueChange={setFulfillmentStatus}
          >
            <SelectTrigger className="h-9 w-full bg-white text-xs">
              <SelectValue placeholder="Fulfillment" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Fulfillment</SelectItem>
              {FULFILLMENT_STATUSES.map((st) => (
                <SelectItem key={st} value={st}>
                  {formatStatusLabel(st)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {filteredOrders.length === 0 ? (
        <div className="rounded-xl border border-zinc-200 bg-white px-6 py-16 text-center shadow-sm">
          <ShoppingCart className="mx-auto size-10 text-zinc-300" />
          <h2 className="mt-3 text-base font-semibold text-zinc-900">
            No orders match your filters
          </h2>
          <Button
            type="button"
            variant="outline"
            onClick={resetFilters}
            className="mt-4 border-zinc-200 text-xs"
          >
            Reset Filters
          </Button>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="border-zinc-200 bg-zinc-50/70 hover:bg-zinc-50/70">
                  <TableHead className="px-5 text-xs font-semibold text-zinc-600">
                    Order
                  </TableHead>
                  <TableHead className="text-xs font-semibold text-zinc-600">
                    Placed
                  </TableHead>
                  <TableHead className="text-xs font-semibold text-zinc-600">
                    Customer
                  </TableHead>
                  <TableHead className="text-right text-xs font-semibold text-zinc-600">
                    Items
                  </TableHead>
                  <TableHead className="text-right text-xs font-semibold text-zinc-600">
                    Total
                  </TableHead>
                  <TableHead className="text-xs font-semibold text-zinc-600">
                    Order Status
                  </TableHead>
                  <TableHead className="text-xs font-semibold text-zinc-600">
                    Payment
                  </TableHead>
                  <TableHead className="text-xs font-semibold text-zinc-600">
                    Fulfillment
                  </TableHead>
                  <TableHead className="px-5 text-right text-xs font-semibold text-zinc-600">
                    Action
                  </TableHead>
                </TableRow>
              </TableHeader>

              <TableBody>
                {filteredOrders.map((order) => {
                  const unitCount = order.items.reduce(
                    (sum, i) => sum + i.quantity,
                    0
                  );
                  return (
                    <TableRow
                      key={order.id}
                      className="border-zinc-200 text-[13px]"
                    >
                      <TableCell className="px-5 font-mono font-semibold text-zinc-900">
                        <Link
                          href={`/admin/orders/${order.orderNumber}`}
                          className="hover:text-indigo-600"
                        >
                          {order.orderNumber}
                        </Link>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-zinc-600">
                        {formatDate(order.createdAt)}
                      </TableCell>
                      <TableCell>
                        <p className="font-medium text-zinc-900">
                          {order.customerName}
                        </p>
                        <p className="text-xs text-zinc-500">
                          {maskPii
                            ? maskEmail(order.customerEmail)
                            : order.customerEmail}
                        </p>
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs text-zinc-700">
                        {unitCount}
                      </TableCell>
                      <TableCell className="text-right font-mono font-semibold text-zinc-900">
                        {formatMoney(order.totalCents)}
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={order.status} />
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={order.paymentStatus} />
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={order.fulfillmentStatus} />
                      </TableCell>
                      <TableCell className="px-5 text-right">
                        <Link
                          href={`/admin/orders/${order.orderNumber}`}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-700"
                        >
                          <span>Manage</span>
                          <ArrowRight className="size-3" />
                        </Link>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </div>
      )}
    </div>
  );
}
