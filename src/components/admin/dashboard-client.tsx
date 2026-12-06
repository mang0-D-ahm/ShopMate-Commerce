"use client";

import { cn } from "cn";
import {
  AlertTriangle,
  ArrowRight,
  DollarSign,
  Eye,
  LifeBuoy,
  RotateCcw,
  ShoppingCart,
} from "lucide-react";
import Link from "next/link";
import * as React from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { StatusBadge } from "@/components/shared/status-badge";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/context/auth-context";
import { useCatalog } from "@/context/catalog-context";
import { useContent } from "@/context/content-context";
import { useInventory } from "@/context/inventory-context";
import { useOrders } from "@/context/orders-context";
import { useReturns } from "@/context/returns-context";
import { useTickets } from "@/context/tickets-context";
import {
  hasAdminAreaPermission,
  isReadOnlyStaffRole,
  maskEmail,
  shouldMaskCustomerPii,
  STAFF_ROLE_META,
} from "@/lib/commerce-rules";
import { formatDate, formatMoney, formatStatusLabel } from "@/lib/format";
import type { Order, OrderStatus } from "@/types/commerce";

type TrendRange = "30d" | "90d" | "all";

interface TrendPoint {
  dateKey: string;
  label: string;
  revenueUsd: number;
  revenueCents: number;
  ordersCount: number;
}

const REFERENCE_ANCHOR_MS = Date.parse("2026-11-26T00:00:00Z");

const shortDayFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

function formatShortDay(isoDate: string): string {
  const ms = Date.parse(isoDate);
  if (Number.isNaN(ms)) return isoDate;
  return shortDayFormatter.format(new Date(ms));
}

function buildTrendSeries(orders: Order[], range: TrendRange): TrendPoint[] {
  const nonCancelled = orders.filter((o) => o.status !== "cancelled");

  // Anchor deterministically against either mock anchor or latest order timestamp
  let maxOrderMs = REFERENCE_ANCHOR_MS;
  for (const order of nonCancelled) {
    const ms = Date.parse(order.createdAt);
    if (!Number.isNaN(ms) && ms > maxOrderMs) {
      maxOrderMs = ms;
    }
  }

  const cutoffDays = range === "30d" ? 30 : range === "90d" ? 90 : null;
  const cutoffMs =
    cutoffDays !== null
      ? maxOrderMs - cutoffDays * 24 * 60 * 60 * 1000
      : null;

  const byDay = new Map<string, { revenueCents: number; ordersCount: number }>();

  for (const order of nonCancelled) {
    const ms = Date.parse(order.createdAt);
    if (Number.isNaN(ms)) continue;
    if (cutoffMs !== null && ms < cutoffMs) continue;

    const dayKey = order.createdAt.slice(0, 10);
    const existing = byDay.get(dayKey) ?? { revenueCents: 0, ordersCount: 0 };
    byDay.set(dayKey, {
      revenueCents: existing.revenueCents + order.totalCents,
      ordersCount: existing.ordersCount + 1,
    });
  }

  return Array.from(byDay.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([dateKey, agg]) => ({
      dateKey,
      label: formatShortDay(`${dateKey}T12:00:00Z`),
      revenueUsd: Number((agg.revenueCents / 100).toFixed(2)),
      revenueCents: agg.revenueCents,
      ordersCount: agg.ordersCount,
    }));
}

interface StatusBucket {
  key: string;
  label: string;
  count: number;
  color: string;
}

const ORDER_STATUS_COLORS: Record<OrderStatus, string> = {
  completed: "#10b981", // emerald-500
  delivered: "#059669", // emerald-600
  confirmed: "#4f46e5", // indigo-600
  processing: "#6366f1", // indigo-500
  shipped: "#0ea5e9", // sky-500
  partially_shipped: "#38bdf8", // sky-400
  pending: "#f59e0b", // amber-500
  on_hold: "#d97706", // amber-600
  cancelled: "#e11d48", // rose-600
};

export function DashboardSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-24 w-full rounded-xl" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Skeleton className="h-28 rounded-xl" />
        <Skeleton className="h-28 rounded-xl" />
        <Skeleton className="h-28 rounded-xl" />
        <Skeleton className="h-28 rounded-xl" />
      </div>
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <Skeleton className="h-88 rounded-xl xl:col-span-8" />
        <Skeleton className="h-88 rounded-xl xl:col-span-4" />
      </div>
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <Skeleton className="h-80 rounded-xl xl:col-span-5" />
        <Skeleton className="h-80 rounded-xl xl:col-span-7" />
      </div>
    </div>
  );
}

export function DashboardClient() {
  const { currentUser } = useAuth();
  const { products } = useCatalog();
  const { inventoryLevels, warehouses } = useInventory();
  const { orders } = useOrders();
  const { returns } = useReturns();
  const { tickets } = useTickets();
  const { reviews } = useContent();

  const [trendRange, setTrendRange] = React.useState<TrendRange>("all");

  const activeRole = currentUser?.staffRole ?? "super_admin";
  const roleMeta = STAFF_ROLE_META[activeRole];
  const isAnalyst = isReadOnlyStaffRole(activeRole);
  const maskPii = shouldMaskCustomerPii(activeRole);

  // 1. Live KPI computations
  const kpiMetrics = React.useMemo(() => {
    const validOrders = orders.filter((o) => o.status !== "cancelled");
    const grossRevenueCents = validOrders.reduce(
      (sum, o) => sum + o.totalCents,
      0
    );
    const aovCents =
      validOrders.length > 0
        ? Math.round(grossRevenueCents / validOrders.length)
        : 0;

    const attentionOrdersCount = orders.filter(
      (o) =>
        o.status === "pending" ||
        o.status === "confirmed" ||
        o.status === "processing" ||
        o.status === "on_hold"
    ).length;

    const activeReturns = returns.filter(
      (r) =>
        r.status !== "refunded" &&
        r.status !== "exchanged" &&
        r.status !== "rejected" &&
        r.status !== "closed"
    );

    const openTickets = tickets.filter(
      (t) => t.status !== "resolved" && t.status !== "closed"
    );
    const aiHandoffCount = openTickets.filter((t) => t.aiHandoff).length;

    return {
      grossRevenueCents,
      aovCents,
      totalOrders: orders.length,
      attentionOrdersCount,
      activeReturnsCount: activeReturns.length,
      openTicketsCount: openTickets.length,
      aiHandoffCount,
    };
  }, [orders, returns, tickets]);

  // 2. Low-Stock Alerts computation (live from Inventory + Catalog)
  const lowStockRows = React.useMemo(() => {
    const variantById = new Map(
      products.flatMap((p) =>
        p.variants.map((v) => [v.id, { product: p, variant: v }])
      )
    );
    const warehouseById = new Map(warehouses.map((w) => [w.id, w]));

    return inventoryLevels
      .map((lvl) => {
        const available = Math.max(0, lvl.onHand - lvl.reserved);
        const info = variantById.get(lvl.variantId);
        const warehouse = warehouseById.get(lvl.warehouseId);
        return {
          id: lvl.id,
          sku: info?.variant.sku ?? lvl.variantId,
          productName: info?.product.name ?? "Unknown Product",
          variantTitle: info?.variant.title ?? "",
          warehouseCode: warehouse?.code ?? lvl.warehouseId,
          available,
          reorderPoint: lvl.reorderPoint,
        };
      })
      .filter((row) => row.available <= row.reorderPoint)
      .sort((a, b) => a.available - b.available || a.sku.localeCompare(b.sku));
  }, [inventoryLevels, products, warehouses]);

  // 3. Charts Data
  const trendData = React.useMemo(
    () => buildTrendSeries(orders, trendRange),
    [orders, trendRange]
  );

  const statusDistribution = React.useMemo<StatusBucket[]>(() => {
    const counts = new Map<OrderStatus, number>();
    for (const order of orders) {
      counts.set(order.status, (counts.get(order.status) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([status, count]) => ({
        key: status,
        label: formatStatusLabel(status),
        count,
        color: ORDER_STATUS_COLORS[status] ?? "#6366f1",
      }))
      .sort((a, b) => b.count - a.count);
  }, [orders]);

  // 4. Action Queues (Top 5 per queue)
  const ordersQueue = React.useMemo(
    () =>
      orders
        .filter(
          (o) =>
            o.status === "pending" ||
            o.status === "confirmed" ||
            o.status === "processing" ||
            o.status === "on_hold"
        )
        .slice(0, 5),
    [orders]
  );

  const returnsQueue = React.useMemo(
    () =>
      returns
        .filter(
          (r) =>
            r.status !== "refunded" &&
            r.status !== "exchanged" &&
            r.status !== "rejected" &&
            r.status !== "closed"
        )
        .slice(0, 5),
    [returns]
  );

  const ticketsQueue = React.useMemo(
    () =>
      tickets
        .filter((t) => t.status !== "resolved" && t.status !== "closed")
        .slice(0, 5),
    [tickets]
  );

  const reviewsQueue = React.useMemo(
    () =>
      reviews
        .filter((r) => r.status === "pending" || r.status === "flagged")
        .slice(0, 5),
    [reviews]
  );

  const productsById = React.useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products]
  );

  if (!currentUser) return null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
                Operations Dashboard
              </h1>
              <Badge
                variant="outline"
                className={cn("text-xs font-medium", roleMeta.badgeClass)}
              >
                {roleMeta.label}
              </Badge>
            </div>
            <p className="text-sm text-zinc-600">{roleMeta.description}</p>
          </div>

          <div className="flex items-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-600">
            <kbd className="rounded border border-zinc-200 bg-white px-1.5 py-0.5 font-mono text-[11px] font-semibold text-zinc-700">
              ⌘K
            </kbd>
            <span>Quick Jump across pages, orders, and SKUs</span>
          </div>
        </div>

        {/* Restricted / Read-Only Role Amber Banner */}
        {isAnalyst ? (
          <div className="flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
            <Eye className="size-4 shrink-0 text-amber-700" />
            <span>
              <strong>Read-Only Analyst Mode:</strong> Customer emails and
              phone numbers are masked (e.g.{" "}
              <span className="font-mono">c***@example.com</span>) and mutation
              actions are disabled across the portal.
            </span>
          </div>
        ) : null}
      </div>

      {/* 4 Compact KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {/* Card 1: Gross Revenue */}
        <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-600">
              Gross Revenue (Simulated)
            </span>
            <span className="flex size-8 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
              <DollarSign className="size-4" />
            </span>
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-zinc-900">
            {formatMoney(kpiMetrics.grossRevenueCents)}
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            AOV{" "}
            <span className="font-mono font-medium text-zinc-700">
              {formatMoney(kpiMetrics.aovCents)}
            </span>{" "}
            excl. cancelled
          </p>
        </div>

        {/* Card 2: Total Orders */}
        <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-600">
              Total Orders
            </span>
            <span className="flex size-8 items-center justify-center rounded-lg bg-sky-50 text-sky-600">
              <ShoppingCart className="size-4" />
            </span>
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-zinc-900">
            {kpiMetrics.totalOrders}
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            <span className="font-mono font-medium text-amber-700">
              {kpiMetrics.attentionOrdersCount}
            </span>{" "}
            pending / processing attention
          </p>
        </div>

        {/* Card 3: Active Returns (RMA) */}
        <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-600">
              Active Returns (RMA)
            </span>
            <span className="flex size-8 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
              <RotateCcw className="size-4" />
            </span>
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-zinc-900">
            {kpiMetrics.activeReturnsCount}
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            Awaiting review, inspection, or refund
          </p>
        </div>

        {/* Card 4: Support & Low Stock */}
        <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-600">
              Support &amp; Low Stock
            </span>
            <span className="flex size-8 items-center justify-center rounded-lg bg-rose-50 text-rose-600">
              <LifeBuoy className="size-4" />
            </span>
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-zinc-900">
            {kpiMetrics.openTicketsCount}{" "}
            <span className="text-base font-normal text-zinc-400">/</span>{" "}
            <span className="text-rose-600">{lowStockRows.length}</span>
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            Open tickets ({kpiMetrics.aiHandoffCount} AI handoff) · Low-stock
            rows
          </p>
        </div>
      </div>

      {/* Interactive Charts Row */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Revenue & Order Trend (8 cols) */}
        <section className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm xl:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-zinc-900">
                Revenue &amp; Order Trend
              </h2>
              <p className="mt-0.5 text-xs text-zinc-500">
                Daily simulated gross order revenue across non-cancelled
                orders
              </p>
            </div>

            <div className="inline-flex rounded-lg border border-zinc-200 bg-zinc-50 p-0.5">
              {(
                [
                  { key: "30d", label: "30D" },
                  { key: "90d", label: "90D" },
                  { key: "all", label: "All" },
                ] as const
              ).map((option) => {
                const active = trendRange === option.key;
                return (
                  <button
                    key={option.key}
                    type="button"
                    onClick={() => setTrendRange(option.key)}
                    className={cn(
                      "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                      active
                        ? "bg-white text-indigo-700 shadow-xs"
                        : "text-zinc-600 hover:text-zinc-900"
                    )}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-6 h-72 w-full">
            {trendData.length === 0 ? (
              <div className="flex h-full items-center justify-center rounded-lg border border-dashed border-zinc-200 text-sm text-zinc-500">
                No order data in the selected time range.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height={288} minWidth={0}>
                <AreaChart
                  data={trendData}
                  margin={{ top: 10, right: 12, left: 0, bottom: 0 }}
                >
                  <defs>
                    <linearGradient
                      id="shopmateRevenueGrad"
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="1"
                    >
                      <stop
                        offset="5%"
                        stopColor="#4f46e5"
                        stopOpacity={0.18}
                      />
                      <stop
                        offset="95%"
                        stopColor="#4f46e5"
                        stopOpacity={0.0}
                      />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    stroke="#e4e4e7"
                    strokeDasharray="3 3"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: "#71717a" }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: "#71717a" }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(val: number) => `$${val}`}
                    width={52}
                  />
                  <Tooltip
                    formatter={(value) => {
                      const num =
                        typeof value === "number" ? value : Number(value ?? 0);
                      return [
                        formatMoney(Math.round(num * 100)),
                        "Gross Revenue",
                      ];
                    }}
                    labelStyle={{ fontSize: 12, fontWeight: 600, color: "#18181b" }}
                    contentStyle={{
                      borderRadius: "8px",
                      borderColor: "#e4e4e7",
                      fontSize: "12px",
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="revenueUsd"
                    stroke="#4f46e5"
                    strokeWidth={2}
                    fill="url(#shopmateRevenueGrad)"
                    activeDot={{ r: 4, fill: "#4f46e5" }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>

        {/* Order Status Distribution (4 cols) */}
        <section className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm xl:col-span-4">
          <div>
            <h2 className="text-base font-semibold text-zinc-900">
              Order Status Distribution
            </h2>
            <p className="mt-0.5 text-xs text-zinc-500">
              Breakdown across {orders.length} live orders
            </p>
          </div>

          <div className="mt-4 h-52 w-full">
            <ResponsiveContainer width="100%" height={208} minWidth={0}>
              <PieChart>
                <Pie
                  data={statusDistribution}
                  dataKey="count"
                  nameKey="label"
                  innerRadius={52}
                  outerRadius={78}
                  paddingAngle={2}
                >
                  {statusDistribution.map((entry) => (
                    <Cell key={entry.key} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(value, name) => [`${value} orders`, String(name)]}
                  contentStyle={{
                    borderRadius: "8px",
                    borderColor: "#e4e4e7",
                    fontSize: "12px",
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-zinc-100 pt-3">
            {statusDistribution.map((bucket) => (
              <div
                key={bucket.key}
                className="flex items-center justify-between gap-2 text-xs"
              >
                <span className="flex min-w-0 items-center gap-1.5 text-zinc-700">
                  <span
                    className="size-2 shrink-0 rounded-full"
                    style={{ backgroundColor: bucket.color }}
                  />
                  <span className="truncate">{bucket.label}</span>
                </span>
                <span className="font-mono font-semibold text-zinc-900">
                  {bucket.count}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Operational Queues & Alerts Row */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Low-Stock Alerts (5 cols) */}
        <section className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm xl:col-span-5">
          <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-4">
            <div className="flex items-center gap-2">
              <AlertTriangle className="size-4 text-amber-600" />
              <h2 className="text-base font-semibold text-zinc-900">
                Low-Stock Alerts
              </h2>
            </div>
            {hasAdminAreaPermission(activeRole, "inventory") ? (
              <Link
                href="/admin/inventory"
                className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-700"
              >
                <span>Manage Inventory</span>
                <ArrowRight className="size-3.5" />
              </Link>
            ) : null}
          </div>

          {lowStockRows.length === 0 ? (
            <div className="px-5 py-12 text-center text-sm text-zinc-500">
              All warehouse SKUs are currently above reorder thresholds.
            </div>
          ) : (
            <div className="divide-y divide-zinc-100">
              {lowStockRows.slice(0, 6).map((row) => (
                <div
                  key={row.id}
                  className="flex items-center justify-between gap-3 px-5 py-3 text-[13px]"
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="truncate font-medium text-zinc-900">
                      {row.productName}
                    </p>
                    <p className="flex items-center gap-2 text-xs text-zinc-500">
                      <span className="font-mono font-medium text-zinc-700">
                        {row.sku}
                      </span>
                      <span>·</span>
                      <span className="font-mono">{row.warehouseCode}</span>
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-2.5">
                    <span className="font-mono text-xs text-zinc-600">
                      <strong
                        className={
                          row.available === 0
                            ? "text-rose-700"
                            : "text-amber-700"
                        }
                      >
                        {row.available}
                      </strong>{" "}
                      / {row.reorderPoint}
                    </span>
                    <StatusBadge
                      status={row.available === 0 ? "failed" : "pending"}
                      label={row.available === 0 ? "Out of Stock" : "Low Stock"}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Action Queues (7 cols) */}
        <section className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm xl:col-span-7">
          <Tabs defaultValue="orders" className="gap-0">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 px-5 py-3.5">
              <h2 className="text-base font-semibold text-zinc-900">
                Action Queues
              </h2>
              <TabsList className="h-auto flex-wrap bg-zinc-100 p-0.5">
                <TabsTrigger value="orders" className="text-xs">
                  Orders ({ordersQueue.length})
                </TabsTrigger>
                <TabsTrigger value="returns" className="text-xs">
                  Returns ({returnsQueue.length})
                </TabsTrigger>
                <TabsTrigger value="support" className="text-xs">
                  Support ({ticketsQueue.length})
                </TabsTrigger>
                <TabsTrigger value="moderation" className="text-xs">
                  Reviews ({reviewsQueue.length})
                </TabsTrigger>
              </TabsList>
            </div>

            {/* Queue 1: Orders to Process */}
            <TabsContent value="orders">
              <div className="divide-y divide-zinc-100">
                {ordersQueue.length === 0 ? (
                  <p className="px-5 py-10 text-center text-sm text-zinc-500">
                    No pending or processing orders in queue.
                  </p>
                ) : (
                  ordersQueue.map((order) => (
                    <div
                      key={order.id}
                      className="flex items-center justify-between gap-3 px-5 py-3.5 text-sm"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-semibold text-zinc-900">
                            {order.orderNumber}
                          </span>
                          <span className="truncate text-xs text-zinc-600">
                            {order.customerName} (
                            {maskPii
                              ? maskEmail(order.customerEmail)
                              : order.customerEmail}
                            )
                          </span>
                        </div>
                        <p className="text-xs text-zinc-500">
                          {formatDate(order.createdAt)} ·{" "}
                          <span className="font-mono font-medium text-zinc-700">
                            {formatMoney(order.totalCents)}
                          </span>
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-3">
                        <StatusBadge status={order.status} />
                        {hasAdminAreaPermission(activeRole, "orders") ? (
                          <Link
                            href={`/admin/orders/${order.orderNumber}`}
                            className="text-xs font-medium text-indigo-600 hover:text-indigo-700"
                          >
                            View →
                          </Link>
                        ) : null}
                      </div>
                    </div>
                  ))
                )}
              </div>
              {hasAdminAreaPermission(activeRole, "orders") ? (
                <div className="border-t border-zinc-100 bg-zinc-50/70 px-5 py-2.5 text-right">
                  <Link
                    href="/admin/orders"
                    className="text-xs font-semibold text-indigo-600 hover:text-indigo-700"
                  >
                    Open Orders Queue →
                  </Link>
                </div>
              ) : null}
            </TabsContent>

            {/* Queue 2: Returns Queue */}
            <TabsContent value="returns">
              <div className="divide-y divide-zinc-100">
                {returnsQueue.length === 0 ? (
                  <p className="px-5 py-10 text-center text-sm text-zinc-500">
                    No active return requests awaiting processing.
                  </p>
                ) : (
                  returnsQueue.map((rma) => (
                    <div
                      key={rma.id}
                      className="flex items-center justify-between gap-3 px-5 py-3.5 text-sm"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-semibold text-zinc-900">
                            {rma.rmaNumber}
                          </span>
                          <span className="font-mono text-xs text-zinc-500">
                            {rma.orderNumber}
                          </span>
                          <span className="truncate text-xs text-zinc-600">
                            {rma.customerName}
                            {rma.customerEmail
                              ? ` (${maskPii ? maskEmail(rma.customerEmail) : rma.customerEmail})`
                              : ""}
                          </span>
                        </div>
                        <p className="truncate text-xs text-zinc-500">
                          {rma.reason} ·{" "}
                          <span className="font-mono font-medium text-zinc-700">
                            {formatMoney(rma.refundAmountCents)}
                          </span>
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-3">
                        <StatusBadge status={rma.status} />
                        {hasAdminAreaPermission(activeRole, "returns") ? (
                          <Link
                            href={`/admin/returns/${rma.rmaNumber}`}
                            className="text-xs font-medium text-indigo-600 hover:text-indigo-700"
                          >
                            Review →
                          </Link>
                        ) : null}
                      </div>
                    </div>
                  ))
                )}
              </div>
              {hasAdminAreaPermission(activeRole, "returns") ? (
                <div className="border-t border-zinc-100 bg-zinc-50/70 px-5 py-2.5 text-right">
                  <Link
                    href="/admin/returns"
                    className="text-xs font-semibold text-indigo-600 hover:text-indigo-700"
                  >
                    Open Returns Queue →
                  </Link>
                </div>
              ) : null}
            </TabsContent>

            {/* Queue 3: Support Inbox */}
            <TabsContent value="support">
              <div className="divide-y divide-zinc-100">
                {ticketsQueue.length === 0 ? (
                  <p className="px-5 py-10 text-center text-sm text-zinc-500">
                    No open support tickets.
                  </p>
                ) : (
                  ticketsQueue.map((ticket) => (
                    <div
                      key={ticket.id}
                      className="flex items-center justify-between gap-3 px-5 py-3.5 text-sm"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-semibold text-zinc-900">
                            {ticket.ticketNumber}
                          </span>
                          <span className="truncate font-medium text-zinc-900">
                            {ticket.subject}
                          </span>
                        </div>
                        <p className="truncate text-xs text-zinc-500">
                          {ticket.customerName} (
                          {maskPii
                            ? maskEmail(ticket.customerEmail)
                            : ticket.customerEmail}
                          ) · Updated {formatDate(ticket.updatedAt)}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-3">
                        <StatusBadge status={ticket.status} />
                        {hasAdminAreaPermission(activeRole, "support") ? (
                          <Link
                            href={`/admin/tickets/${ticket.id}`}
                            className="text-xs font-medium text-indigo-600 hover:text-indigo-700"
                          >
                            Open →
                          </Link>
                        ) : null}
                      </div>
                    </div>
                  ))
                )}
              </div>
              {hasAdminAreaPermission(activeRole, "support") ? (
                <div className="border-t border-zinc-100 bg-zinc-50/70 px-5 py-2.5 text-right">
                  <Link
                    href="/admin/tickets"
                    className="text-xs font-semibold text-indigo-600 hover:text-indigo-700"
                  >
                    Open Support Inbox →
                  </Link>
                </div>
              ) : null}
            </TabsContent>

            {/* Queue 4: Review Moderation */}
            <TabsContent value="moderation">
              <div className="divide-y divide-zinc-100">
                {reviewsQueue.length === 0 ? (
                  <p className="px-5 py-10 text-center text-sm text-zinc-500">
                    No pending or flagged product reviews.
                  </p>
                ) : (
                  reviewsQueue.map((rev) => {
                    const product = productsById.get(rev.productId);
                    return (
                      <div
                        key={rev.id}
                        className="flex items-center justify-between gap-3 px-5 py-3.5 text-sm"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-zinc-500">
                              {rev.id}
                            </span>
                            <span className="truncate font-medium text-zinc-900">
                              {rev.title}
                            </span>
                          </div>
                          <p className="truncate text-xs text-zinc-500">
                            {product?.name ?? rev.productId} · By{" "}
                            {rev.authorName} · {rev.rating}/5 stars
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-3">
                          <StatusBadge status={rev.status} />
                          {hasAdminAreaPermission(activeRole, "reviews") ? (
                            <Link
                              href="/admin/moderation"
                              className="text-xs font-medium text-indigo-600 hover:text-indigo-700"
                            >
                              Moderate →
                            </Link>
                          ) : null}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
              {hasAdminAreaPermission(activeRole, "reviews") ? (
                <div className="border-t border-zinc-100 bg-zinc-50/70 px-5 py-2.5 text-right">
                  <Link
                    href="/admin/moderation"
                    className="text-xs font-semibold text-indigo-600 hover:text-indigo-700"
                  >
                    Open Moderation Queue →
                  </Link>
                </div>
              ) : null}
            </TabsContent>
          </Tabs>
        </section>
      </div>
    </div>
  );
}
