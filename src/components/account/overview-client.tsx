"use client";

import {
  ArrowRight,
  LifeBuoy,
  Package,
  RotateCcw,
  ShoppingBag,
  Truck,
} from "lucide-react";
import Link from "next/link";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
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
import { useReturns } from "@/context/returns-context";
import { useTickets } from "@/context/tickets-context";
import { formatDate, formatMoney } from "@/lib/format";

export function OverviewClient() {
  const { currentUser } = useAuth();
  const { getCustomerOrders } = useOrders();
  const { getCustomerReturns } = useReturns();
  const { getCustomerTickets } = useTickets();

  if (!currentUser) return null;

  const firstName = currentUser.fullName.split(" ")[0] || "there";
  const customerOrders = getCustomerOrders(currentUser.email);
  const recentOrders = customerOrders.slice(0, 5);

  const activeOrderCount = customerOrders.filter(
    (o) =>
      o.status !== "delivered" &&
      o.status !== "completed" &&
      o.status !== "cancelled"
  ).length;

  const activeShipmentsCount = customerOrders.filter(
    (o) => o.status === "shipped" || o.status === "partially_shipped"
  ).length;

  const customerReturns = getCustomerReturns(
    currentUser.id,
    currentUser.email
  );
  const activeReturnsCount = customerReturns.filter(
    (r) =>
      r.status !== "refunded" &&
      r.status !== "rejected" &&
      r.status !== "closed"
  ).length;

  const customerTickets = getCustomerTickets(
    currentUser.id,
    currentUser.email
  );
  const openTicketsCount = customerTickets.filter(
    (t) => t.status !== "resolved" && t.status !== "closed"
  ).length;

  const kpis = [
    {
      label: "Total Orders",
      value: customerOrders.length,
      sub: `${activeOrderCount} active`,
      icon: Package,
    },
    {
      label: "Active Shipments",
      value: activeShipmentsCount,
      sub: "In transit or split",
      icon: Truck,
    },
    {
      label: "Active Returns",
      value: activeReturnsCount,
      sub: `${customerReturns.length} total RMAs`,
      icon: RotateCcw,
    },
    {
      label: "Open Tickets",
      value: openTicketsCount,
      sub: `${customerTickets.length} total threads`,
      icon: LifeBuoy,
    },
  ];

  return (
    <div className="space-y-8">
      {/* Welcome Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 sm:text-3xl">
              Welcome back, {firstName}
            </h1>
            <StatusBadge status={currentUser.status} />
          </div>
          <p className="text-sm text-zinc-600">
            Track deliveries, manage recent orders, and check return or support
            updates.
          </p>
        </div>

        <Button
          asChild
          className="bg-indigo-600 text-white hover:bg-indigo-700"
        >
          <Link href="/">
            <ShoppingBag className="size-4" />
            <span>Continue Shopping</span>
          </Link>
        </Button>
      </div>

      {/* 4 Compact KPI Summary Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div
              key={kpi.label}
              className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-zinc-600">
                  {kpi.label}
                </span>
                <span className="flex size-8 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
                  <Icon className="size-4" />
                </span>
              </div>
              <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-zinc-900">
                {kpi.value}
              </p>
              <p className="mt-0.5 text-xs text-zinc-500">{kpi.sub}</p>
            </div>
          );
        })}
      </div>

      {/* Recent Orders Card */}
      <section className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-zinc-200 px-6 py-4">
          <h2 className="text-base font-semibold text-zinc-900">
            Recent Orders
          </h2>
          <Link
            href="/account/orders"
            className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 transition-colors hover:text-indigo-700"
          >
            <span>View All Orders</span>
            <ArrowRight className="size-3.5" />
          </Link>
        </div>

        {recentOrders.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-zinc-900">No orders yet</p>
            <p className="mt-1 text-xs text-zinc-500">
              Your completed and active purchases will appear here.
            </p>
            <Button
              asChild
              variant="outline"
              size="sm"
              className="mt-4 border-zinc-200"
            >
              <Link href="/search">Browse Catalog</Link>
            </Button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="border-zinc-200 bg-zinc-50/70 hover:bg-zinc-50/70">
                  <TableHead className="px-6 text-xs font-semibold text-zinc-600">
                    Order
                  </TableHead>
                  <TableHead className="text-xs font-semibold text-zinc-600">
                    Placed
                  </TableHead>
                  <TableHead className="text-xs font-semibold text-zinc-600">
                    Items
                  </TableHead>
                  <TableHead className="text-xs font-semibold text-zinc-600">
                    Status
                  </TableHead>
                  <TableHead className="text-xs font-semibold text-zinc-600">
                    Fulfillment
                  </TableHead>
                  <TableHead className="text-right text-xs font-semibold text-zinc-600">
                    Total
                  </TableHead>
                  <TableHead className="px-6 text-right text-xs font-semibold text-zinc-600">
                    Action
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recentOrders.map((order) => (
                  <TableRow key={order.id} className="border-zinc-200">
                    <TableCell className="px-6 font-mono text-sm font-semibold text-zinc-900">
                      <Link
                        href={`/account/orders/${order.orderNumber}`}
                        className="hover:text-indigo-600"
                      >
                        {order.orderNumber}
                      </Link>
                    </TableCell>
                    <TableCell className="text-xs text-zinc-600">
                      {formatDate(order.createdAt)}
                    </TableCell>
                    <TableCell className="font-mono text-xs text-zinc-600">
                      {order.items.reduce((sum, i) => sum + i.quantity, 0)}
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={order.status} />
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={order.fulfillmentStatus} />
                    </TableCell>
                    <TableCell className="text-right font-mono text-sm font-semibold text-zinc-900">
                      {formatMoney(order.totalCents)}
                    </TableCell>
                    <TableCell className="px-6 text-right">
                      <Link
                        href={`/account/orders/${order.orderNumber}`}
                        className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-700"
                      >
                        <span>View Details</span>
                        <ArrowRight className="size-3" />
                      </Link>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>

      {/* Two-Column Activity Row */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Active Returns Snapshot */}
        <section className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-zinc-200 px-6 py-4">
            <h2 className="text-base font-semibold text-zinc-900">
              Active Returns Snapshot
            </h2>
            <Link
              href="/account/returns"
              className="text-xs font-semibold text-indigo-600 hover:text-indigo-700"
            >
              Manage Returns →
            </Link>
          </div>

          {customerReturns.length === 0 ? (
            <div className="px-6 py-10 text-center text-xs text-zinc-500">
              No return requests on file.
            </div>
          ) : (
            <div className="divide-y divide-zinc-200">
              {customerReturns.slice(0, 3).map((rma) => (
                <div
                  key={rma.id}
                  className="flex items-center justify-between gap-3 px-6 py-4"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2">
                      <Link
                        href={`/account/returns/${rma.rmaNumber}`}
                        className="font-mono text-sm font-semibold text-zinc-900 hover:text-indigo-600"
                      >
                        {rma.rmaNumber}
                      </Link>
                      <span className="text-xs text-zinc-400">·</span>
                      <Link
                        href={`/account/orders/${rma.orderNumber}`}
                        className="font-mono text-xs font-medium text-indigo-600 hover:underline"
                      >
                        {rma.orderNumber}
                      </Link>
                    </div>
                    <p className="truncate text-xs text-zinc-500">
                      {rma.reason}
                    </p>
                  </div>
                  <StatusBadge status={rma.status} />
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Open Support Tickets */}
        <section className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-zinc-200 px-6 py-4">
            <h2 className="text-base font-semibold text-zinc-900">
              Open Support Tickets
            </h2>
            <Link
              href="/account/tickets"
              className="text-xs font-semibold text-indigo-600 hover:text-indigo-700"
            >
              View Tickets →
            </Link>
          </div>

          {customerTickets.length === 0 ? (
            <div className="px-6 py-10 text-center text-xs text-zinc-500">
              No support tickets opened yet.
            </div>
          ) : (
            <div className="divide-y divide-zinc-200">
              {customerTickets.slice(0, 3).map((ticket) => (
                <div
                  key={ticket.id}
                  className="flex items-center justify-between gap-3 px-6 py-4"
                >
                  <div className="min-w-0 space-y-0.5">
                    <Link
                      href={`/account/tickets/${ticket.id}`}
                      className="block truncate text-sm font-medium text-zinc-900 hover:text-indigo-600"
                    >
                      {ticket.subject}
                    </Link>
                    <p className="text-xs text-zinc-500">
                      <Link
                        href={`/account/tickets/${ticket.id}`}
                        className="font-mono font-medium text-zinc-700 hover:text-indigo-600"
                      >
                        {ticket.ticketNumber}
                      </Link>{" "}
                      · Updated {formatDate(ticket.updatedAt)}
                    </p>
                  </div>
                  <StatusBadge status={ticket.status} />
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
