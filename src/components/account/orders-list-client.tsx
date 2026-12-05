"use client";

import { cn } from "cn";
import { ArrowRight, Package, Search, X } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import * as React from "react";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/context/auth-context";
import { useOrders } from "@/context/orders-context";
import { formatDate, formatMoney } from "@/lib/format";

type OrderFilterTab = "all" | "active" | "delivered" | "cancelled";

const FILTER_TABS: { key: OrderFilterTab; label: string }[] = [
  { key: "all", label: "All" },
  { key: "active", label: "Active" },
  { key: "delivered", label: "Delivered" },
  { key: "cancelled", label: "Cancelled" },
];

export function OrdersListClient() {
  const { currentUser } = useAuth();
  const { getCustomerOrders } = useOrders();
  const [searchQuery, setSearchQuery] = React.useState("");
  const [activeTab, setActiveTab] = React.useState<OrderFilterTab>("all");

  const customerOrders = React.useMemo(
    () => (currentUser ? getCustomerOrders(currentUser.email) : []),
    [currentUser, getCustomerOrders]
  );

  const filteredOrders = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return customerOrders.filter((order) => {
      if (activeTab === "active") {
        if (
          order.status === "delivered" ||
          order.status === "completed" ||
          order.status === "cancelled"
        ) {
          return false;
        }
      } else if (activeTab === "delivered") {
        if (order.status !== "delivered" && order.status !== "completed") {
          return false;
        }
      } else if (activeTab === "cancelled") {
        if (order.status !== "cancelled") {
          return false;
        }
      }

      if (q) {
        const haystack = [
          order.orderNumber,
          ...order.items.map((item) => item.productName),
          ...order.items.map((item) => item.sku),
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });
  }, [customerOrders, activeTab, searchQuery]);

  if (!currentUser) return null;

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="space-y-4 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
              Your Orders
            </h1>
            <p className="mt-1 text-sm text-zinc-600">
              View order statuses, carrier tracking, and manage eligible
              cancellations or returns.
            </p>
          </div>
          <span className="font-mono text-xs text-zinc-500">
            {filteredOrders.length} of {customerOrders.length} orders
          </span>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap gap-1.5">
            {FILTER_TABS.map((tab) => {
              const active = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveTab(tab.key)}
                  className={cn(
                    "rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors",
                    active
                      ? "border-indigo-600 bg-indigo-50 text-indigo-700"
                      : "border-zinc-200 bg-zinc-50 text-zinc-600 hover:border-zinc-300 hover:text-zinc-900"
                  )}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" />
            <Input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search order # or product..."
              aria-label="Search orders"
              className="h-9 bg-white pr-9 pl-9 text-sm"
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear search"
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-0.5 text-zinc-400 hover:text-zinc-700"
              >
                <X className="size-3.5" />
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {/* Orders List or Empty State */}
      {filteredOrders.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-zinc-200 bg-white px-6 py-16 text-center shadow-sm">
          <div className="flex size-12 items-center justify-center rounded-full border border-zinc-200 bg-zinc-50 text-zinc-500">
            <Package className="size-5" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-zinc-900">
            No matching orders found
          </h2>
          <p className="mt-1.5 max-w-md text-sm text-zinc-600">
            {customerOrders.length === 0
              ? "You haven't placed an order yet. Explore our catalog to get started."
              : "Try switching status tabs or clearing your search query."}
          </p>
          <div className="mt-6 flex flex-wrap gap-2.5">
            {searchQuery || activeTab !== "all" ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setSearchQuery("");
                  setActiveTab("all");
                }}
              >
                Clear Filters
              </Button>
            ) : null}
            <Button
              asChild
              className="bg-indigo-600 text-white hover:bg-indigo-700"
            >
              <Link href="/search">Browse Catalog</Link>
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredOrders.map((order) => {
            const totalItemsCount = order.items.reduce(
              (sum, i) => sum + i.quantity,
              0
            );
            const previewItems = order.items.slice(0, 2);

            return (
              <article
                key={order.id}
                className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm transition-shadow hover:shadow-md sm:p-6"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <Link
                        href={`/account/orders/${order.orderNumber}`}
                        className="font-mono text-base font-semibold text-zinc-900 transition-colors hover:text-indigo-600"
                      >
                        {order.orderNumber}
                      </Link>
                      <span className="text-xs text-zinc-400">·</span>
                      <span className="text-xs text-zinc-600">
                        Placed {formatDate(order.createdAt)}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-500">
                      {order.shippingMethodName} · {totalItemsCount}{" "}
                      {totalItemsCount === 1 ? "item" : "items"}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={order.status} />
                    <StatusBadge status={order.paymentStatus} />
                    <StatusBadge status={order.fulfillmentStatus} />
                  </div>
                </div>

                <div className="mt-4 flex flex-col justify-between gap-4 border-t border-zinc-100 pt-4 sm:flex-row sm:items-center">
                  {/* First 1-2 Item Thumbnails + Item Count */}
                  <div className="flex items-center gap-3">
                    <div className="flex -space-x-2">
                      {previewItems.map((item) => (
                        <div
                          key={item.id}
                          className="relative size-12 overflow-hidden rounded-lg border border-zinc-200 bg-zinc-100 ring-2 ring-white"
                        >
                          <Image
                            src={item.imageUrl}
                            alt={item.productName}
                            fill
                            sizes="48px"
                            className="object-cover"
                          />
                        </div>
                      ))}
                    </div>
                    <div className="min-w-0 text-xs text-zinc-600">
                      <p className="truncate font-medium text-zinc-900">
                        {previewItems[0]?.productName}
                        {order.items.length > 1
                          ? ` + ${order.items.length - 1} more`
                          : ""}
                      </p>
                      <p className="text-zinc-500">
                        Ship to {order.shippingAddressSnapshot.city},{" "}
                        {order.shippingAddressSnapshot.state}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-4 sm:justify-end">
                    <div className="text-left sm:text-right">
                      <p className="text-[11px] font-medium text-zinc-500 uppercase">
                        Total
                      </p>
                      <p className="font-mono text-base font-semibold text-zinc-900">
                        {formatMoney(order.totalCents)}
                      </p>
                    </div>

                    <Button
                      asChild
                      variant="outline"
                      size="sm"
                      className="border-zinc-200 text-zinc-900 hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700"
                    >
                      <Link href={`/account/orders/${order.orderNumber}`}>
                        <span>View Order</span>
                        <ArrowRight className="size-3.5" />
                      </Link>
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
