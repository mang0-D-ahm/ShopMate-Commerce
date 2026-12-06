"use client";

import { cn } from "cn";
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  DollarSign,
  Download,
  Eye,
  Package,
  RotateCcw,
  Truck,
} from "lucide-react";
import * as React from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import { RestrictedAccessCard } from "@/components/admin/restricted-access-card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAdminSystem } from "@/context/admin-system-context";
import { useAuth } from "@/context/auth-context";
import { useCatalog } from "@/context/catalog-context";
import { useInventory } from "@/context/inventory-context";
import { useOrders } from "@/context/orders-context";
import { useReturns } from "@/context/returns-context";
import { apiGet, getErrorMessage, IS_API_MODE } from "@/lib/api-client";
import { canViewReports, shouldMaskCustomerPii } from "@/lib/commerce-rules";
import { formatMoney } from "@/lib/format";
import type { CarrierCode } from "@/types/commerce";

type ReportTab = "sales" | "inventory" | "returns" | "carriers";
type DateRange = "30d" | "90d" | "all";

const ANCHOR_MS = Date.parse("2026-11-26T00:00:00Z");

const shortDayFmt = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

function isWithinRange(iso: string, range: DateRange, maxMs: number): boolean {
  if (range === "all") return true;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return false;
  const days = range === "30d" ? 30 : 90;
  return ms >= maxMs - days * 24 * 60 * 60 * 1000;
}

function escapeCsv(val: string | number): string {
  const s = String(val);
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function ReportsSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-24 w-full rounded-xl" />
      <Skeleton className="h-10 w-96 rounded-lg" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
      </div>
      <Skeleton className="h-80 w-full rounded-xl" />
    </div>
  );
}

export function ReportsClient() {
  const { currentUser } = useAuth();
  const { recordAuditLog } = useAdminSystem();
  const { products, categories } = useCatalog();
  const { inventoryLevels, warehouses } = useInventory();
  const { orders, shipments } = useOrders();
  const { returns } = useReturns();

  const [activeTab, setActiveTab] = React.useState<ReportTab>("sales");
  const [dateRange, setDateRange] = React.useState<DateRange>("all");

  const activeRole = currentUser?.staffRole;
  const canView = canViewReports(activeRole);
  const maskPii = shouldMaskCustomerPii(activeRole);

  const maxOrderMs = React.useMemo(() => {
    let max = ANCHOR_MS;
    for (const o of orders) {
      const ms = Date.parse(o.createdAt);
      if (!Number.isNaN(ms) && ms > max) max = ms;
    }
    return max;
  }, [orders]);

  // 1. Sales & Revenue calculations
  const salesMetrics = React.useMemo(() => {
    const rangedOrders = orders.filter(
      (o) =>
        o.status !== "cancelled" && isWithinRange(o.createdAt, dateRange, maxOrderMs)
    );
    const rangedReturns = returns.filter(
      (r) =>
        r.refundStatus === "processed" &&
        isWithinRange(r.createdAt, dateRange, maxOrderMs)
    );

    const grossCents = rangedOrders.reduce((s, o) => s + o.totalCents, 0);
    const refundsCents = rangedReturns.reduce(
      (s, r) => s + r.refundAmountCents,
      0
    );
    const netCents = Math.max(0, grossCents - refundsCents);
    const aovCents =
      rangedOrders.length > 0
        ? Math.round(grossCents / rangedOrders.length)
        : 0;

    // Daily trend
    const byDay = new Map<string, number>();
    for (const order of rangedOrders) {
      const key = order.createdAt.slice(0, 10);
      byDay.set(key, (byDay.get(key) ?? 0) + order.totalCents);
    }
    const trendSeries = Array.from(byDay.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([day, cents]) => ({
        day,
        label: shortDayFmt.format(new Date(`${day}T12:00:00Z`)),
        revenueUsd: Number((cents / 100).toFixed(2)),
        cents,
      }));

    // Category Revenue breakdown
    const productById = new Map(products.map((p) => [p.id, p]));
    const catById = new Map(categories.map((c) => [c.id, c]));
    const catRevMap = new Map<
      string,
      { name: string; revenueCents: number; units: number }
    >();

    for (const order of rangedOrders) {
      for (const item of order.items) {
        const prod = productById.get(item.productId);
        const cat = prod ? catById.get(prod.categoryId) : null;
        const rootCat =
          cat?.parentId && catById.get(cat.parentId)
            ? catById.get(cat.parentId)
            : cat;
        const catKey = rootCat?.id ?? "other";
        const catName = rootCat?.name ?? "Other";
        const prev = catRevMap.get(catKey) ?? {
          name: catName,
          revenueCents: 0,
          units: 0,
        };
        catRevMap.set(catKey, {
          name: catName,
          revenueCents: prev.revenueCents + item.totalCents,
          units: prev.units + item.quantity,
        });
      }
    }

    const categoryRows = Array.from(catRevMap.values())
      .sort((a, b) => b.revenueCents - a.revenueCents)
      .map((row) => ({
        ...row,
        revenueUsd: Number((row.revenueCents / 100).toFixed(2)),
      }));

    return {
      grossCents,
      refundsCents,
      netCents,
      aovCents,
      orderCount: rangedOrders.length,
      trendSeries,
      categoryRows,
    };
  }, [orders, returns, products, categories, dateRange, maxOrderMs]);

  // 2. Inventory Valuation calculations
  const inventoryMetrics = React.useMemo(() => {
    const variantPriceById = new Map<
      string,
      { priceCents: number; sku: string; productName: string }
    >();
    for (const p of products) {
      for (const v of p.variants) {
        variantPriceById.set(v.id, {
          priceCents: v.priceCents,
          sku: v.sku,
          productName: p.name,
        });
      }
    }
    const warehouseById = new Map(warehouses.map((w) => [w.id, w]));

    let retailOnHandCents = 0;
    let reservedValueCents = 0;
    let lowStockCount = 0;
    let outOfStockCount = 0;

    const whAgg = new Map<
      string,
      { code: string; name: string; onHand: number; reserved: number }
    >();
    for (const wh of warehouses) {
      whAgg.set(wh.id, { code: wh.code, name: wh.name, onHand: 0, reserved: 0 });
    }

    const atRiskRows: {
      id: string;
      sku: string;
      productName: string;
      warehouseCode: string;
      available: number;
      reorderPoint: number;
      valueAtRiskCents: number;
    }[] = [];

    for (const lvl of inventoryLevels) {
      const info = variantPriceById.get(lvl.variantId);
      const priceCents = info?.priceCents ?? 0;
      const available = Math.max(0, lvl.onHand - lvl.reserved);

      retailOnHandCents += lvl.onHand * priceCents;
      reservedValueCents += lvl.reserved * priceCents;

      const whEntry = whAgg.get(lvl.warehouseId);
      if (whEntry) {
        whEntry.onHand += lvl.onHand;
        whEntry.reserved += lvl.reserved;
      }

      if (available === 0) {
        outOfStockCount += 1;
      } else if (available <= lvl.reorderPoint) {
        lowStockCount += 1;
      }

      if (available <= lvl.reorderPoint) {
        atRiskRows.push({
          id: lvl.id,
          sku: info?.sku ?? lvl.variantId,
          productName: info?.productName ?? "Unknown Product",
          warehouseCode: warehouseById.get(lvl.warehouseId)?.code ?? lvl.warehouseId,
          available,
          reorderPoint: lvl.reorderPoint,
          valueAtRiskCents: available * priceCents,
        });
      }
    }

    return {
      retailOnHandCents,
      reservedValueCents,
      lowStockCount,
      outOfStockCount,
      warehouseBars: Array.from(whAgg.values()),
      atRiskRows: atRiskRows.sort((a, b) => a.available - b.available),
    };
  }, [inventoryLevels, products, warehouses]);

  // 3. Returns & RMA calculations
  const returnsMetrics = React.useMemo(() => {
    const rangedReturns = returns.filter((r) =>
      isWithinRange(r.createdAt, dateRange, maxOrderMs)
    );
    const rangedOrders = orders.filter((o) =>
      isWithinRange(o.createdAt, dateRange, maxOrderMs)
    );

    const totalRmas = rangedReturns.length;
    const returnRatePct =
      rangedOrders.length > 0
        ? ((totalRmas / rangedOrders.length) * 100).toFixed(1)
        : "0.0";
    const totalRefundValueCents = rangedReturns
      .filter((r) => r.status !== "rejected")
      .reduce((sum, r) => sum + r.refundAmountCents, 0);

    const resellableOrLikeNew = rangedReturns.filter(
      (r) =>
        r.inspectionCondition === "resellable" ||
        r.inspectionCondition === "like_new" ||
        r.inspectionCondition === "unopened"
    ).length;
    const inspectedTotal = rangedReturns.filter(
      (r) => Boolean(r.inspectionCondition)
    ).length;
    const restockedRatePct =
      inspectedTotal > 0
        ? ((resellableOrLikeNew / inspectedTotal) * 100).toFixed(0)
        : "0";

    const reasonMap = new Map<string, number>();
    for (const rma of rangedReturns) {
      reasonMap.set(rma.reason, (reasonMap.get(rma.reason) ?? 0) + 1);
    }
    const reasonBars = Array.from(reasonMap.entries())
      .map(([reason, count]) => ({ reason, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);

    const resolutionRows = [
      {
        label: "Refunded",
        count: rangedReturns.filter((r) => r.status === "refunded").length,
        cents: rangedReturns
          .filter((r) => r.status === "refunded")
          .reduce((s, r) => s + r.refundAmountCents, 0),
      },
      {
        label: "Exchanged",
        count: rangedReturns.filter((r) => r.status === "exchanged").length,
        cents: rangedReturns
          .filter((r) => r.status === "exchanged")
          .reduce((s, r) => s + r.refundAmountCents, 0),
      },
      {
        label: "Rejected",
        count: rangedReturns.filter((r) => r.status === "rejected").length,
        cents: 0,
      },
      {
        label: "In Progress",
        count: rangedReturns.filter(
          (r) =>
            r.status !== "refunded" &&
            r.status !== "exchanged" &&
            r.status !== "rejected" &&
            r.status !== "closed"
        ).length,
        cents: rangedReturns
          .filter(
            (r) =>
              r.status !== "refunded" &&
              r.status !== "exchanged" &&
              r.status !== "rejected" &&
              r.status !== "closed"
          )
          .reduce((s, r) => s + r.refundAmountCents, 0),
      },
    ];

    return {
      totalRmas,
      returnRatePct,
      totalRefundValueCents,
      restockedRatePct,
      reasonBars,
      resolutionRows,
    };
  }, [returns, orders, dateRange, maxOrderMs]);

  // 4. Fulfillment & Carriers calculations
  const carrierMetrics = React.useMemo(() => {
    const rangedShipments = shipments.filter((s) =>
      isWithinRange(s.createdAt, dateRange, maxOrderMs)
    );
    const total = rangedShipments.length;
    const delivered = rangedShipments.filter(
      (s) => s.status === "delivered"
    ).length;
    const deliveredRatePct =
      total > 0 ? ((delivered / total) * 100).toFixed(1) : "0.0";
    const activeTransit = rangedShipments.filter(
      (s) =>
        s.status === "label_created" ||
        s.status === "picked_up" ||
        s.status === "in_transit" ||
        s.status === "out_for_delivery"
    ).length;
    const exceptions = rangedShipments.filter(
      (s) =>
        s.status === "delayed" ||
        s.status === "exception" ||
        s.status === "returned_to_sender"
    ).length;

    const carrierList: CarrierCode[] = ["USPS", "UPS", "FedEx", "DHL"];
    const carrierRows = carrierList.map((carrier) => {
      const list = rangedShipments.filter((s) => s.carrier === carrier);
      return {
        carrier,
        total: list.length,
        delivered: list.filter((s) => s.status === "delivered").length,
        inTransit: list.filter(
          (s) =>
            s.status === "label_created" ||
            s.status === "picked_up" ||
            s.status === "in_transit" ||
            s.status === "out_for_delivery"
        ).length,
        exceptions: list.filter(
          (s) =>
            s.status === "delayed" ||
            s.status === "exception" ||
            s.status === "returned_to_sender"
        ).length,
      };
    });

    return {
      total,
      deliveredRatePct,
      activeTransit,
      exceptions,
      carrierRows,
    };
  }, [shipments, dateRange, maxOrderMs]);

  if (!canView) {
    return (
      <RestrictedAccessCard role={activeRole} areaName="Reports & Analytics" />
    );
  }

  const handleExportActiveReport = async () => {
    let filename = `shopmate-report-${activeTab}.csv`;
    let csvText = "";

    if (IS_API_MODE) {
      const apiReportType = activeTab === "carriers" ? "fulfillment" : activeTab;
      const apiRange = dateRange === "all" ? "90d" : dateRange;
      filename = `shopmate-${apiReportType}-report-${dateRange}.csv`;
      try {
        csvText = await apiGet<string>(
          `/v1/admin/reports/${apiReportType}/export.csv?range=${encodeURIComponent(apiRange)}`,
          { realm: "admin", responseType: "text" }
        );
      } catch (err) {
        toast.error(getErrorMessage(err, "Unable to export report CSV."));
        return;
      }
    } else {
      let csvLines: string[] = [];
      if (activeTab === "sales") {
        filename = `shopmate-sales-report-${dateRange}.csv`;
        csvLines = [
          ["Category", "Units Sold", "Gross Revenue (USD)"].join(","),
          ...salesMetrics.categoryRows.map((row) =>
            [row.name, row.units, row.revenueUsd.toFixed(2)]
              .map(escapeCsv)
              .join(",")
          ),
        ];
      } else if (activeTab === "inventory") {
        filename = `shopmate-inventory-valuation.csv`;
        csvLines = [
          ["SKU", "Product", "Warehouse", "Available", "Reorder Point", "Retail Value (USD)"].join(","),
          ...inventoryMetrics.atRiskRows.map((row) =>
            [
              row.sku,
              row.productName,
              row.warehouseCode,
              row.available,
              row.reorderPoint,
              (row.valueAtRiskCents / 100).toFixed(2),
            ]
              .map(escapeCsv)
              .join(",")
          ),
        ];
      } else if (activeTab === "returns") {
        filename = `shopmate-returns-report-${dateRange}.csv`;
        csvLines = [
          ["Resolution Bucket", "RMA Count", "Simulated Refund Value (USD)"].join(","),
          ...returnsMetrics.resolutionRows.map((row) =>
            [row.label, row.count, (row.cents / 100).toFixed(2)]
              .map(escapeCsv)
              .join(",")
          ),
        ];
      } else {
        filename = `shopmate-carrier-performance-${dateRange}.csv`;
        csvLines = [
          ["Carrier", "Total Shipments", "Delivered", "Active In Transit", "Delayed / Exceptions"].join(","),
          ...carrierMetrics.carrierRows.map((row) =>
            [row.carrier, row.total, row.delivered, row.inTransit, row.exceptions]
              .map(escapeCsv)
              .join(",")
          ),
        ];
      }
      csvText = csvLines.join("\n");
    }

    const blob = new Blob([csvText], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);

    recordAuditLog({
      actorId: currentUser?.id,
      actorName: currentUser?.fullName ?? "Staff Operator",
      actorRole: activeRole ?? "analyst",
      action: "report.export",
      resourceType: "report",
      resourceId: activeTab,
      summary: `Exported ${activeTab} CSV report (${dateRange})`,
      metadata: { tab: activeTab, range: dateRange, filename },
    });

    toast.success(`Exported ${filename}`, {
      description: "Audit log entry recorded.",
    });
  };

  return (
    <div className="space-y-6">
      {maskPii ? (
        <div className="flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <Eye className="size-4 shrink-0 text-amber-700" />
          <span>
            <strong>Analyst Report Mode:</strong> Reports display aggregated
            commercial metrics without exposing raw customer PII.
          </span>
        </div>
      ) : null}

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
            Reports &amp; Analytics
          </h1>
          <p className="text-sm text-zinc-600">
            Financial performance, multi-warehouse valuation, RMA trends, and US
            carrier SLAs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-lg border border-zinc-200 bg-zinc-50 p-0.5">
            {(
              [
                { key: "30d", label: "30D" },
                { key: "90d", label: "90D" },
                { key: "all", label: "All" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setDateRange(opt.key)}
                className={cn(
                  "rounded-md px-3 py-1 text-xs font-medium transition-colors",
                  dateRange === opt.key
                    ? "bg-white text-indigo-700 shadow-xs"
                    : "text-zinc-600 hover:text-zinc-900"
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleExportActiveReport}
            className="inline-flex h-9 items-center gap-2 rounded-lg bg-indigo-600 px-3.5 text-xs font-medium text-white transition-colors hover:bg-indigo-700"
          >
            <Download className="size-3.5" />
            <span>Export Active Report (CSV)</span>
          </button>
        </div>
      </div>

      {/* 4 Analytical Tabs */}
      <Tabs
        value={activeTab}
        onValueChange={(v) => setActiveTab(v as ReportTab)}
        className="space-y-6"
      >
        <TabsList className="h-auto flex-wrap rounded-xl border border-zinc-200 bg-white p-1.5 shadow-sm">
          <TabsTrigger
            value="sales"
            className="rounded-lg px-4 py-2 text-xs font-medium data-[state=active]:bg-indigo-600 data-[state=active]:text-white data-active:bg-indigo-600 data-active:text-white"
          >
            Sales &amp; Revenue
          </TabsTrigger>
          <TabsTrigger
            value="inventory"
            className="rounded-lg px-4 py-2 text-xs font-medium data-[state=active]:bg-indigo-600 data-[state=active]:text-white data-active:bg-indigo-600 data-active:text-white"
          >
            Inventory Valuation
          </TabsTrigger>
          <TabsTrigger
            value="returns"
            className="rounded-lg px-4 py-2 text-xs font-medium data-[state=active]:bg-indigo-600 data-[state=active]:text-white data-active:bg-indigo-600 data-active:text-white"
          >
            Returns &amp; RMA
          </TabsTrigger>
          <TabsTrigger
            value="carriers"
            className="rounded-lg px-4 py-2 text-xs font-medium data-[state=active]:bg-indigo-600 data-[state=active]:text-white data-active:bg-indigo-600 data-active:text-white"
          >
            Fulfillment &amp; Carriers
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: Sales & Revenue */}
        <TabsContent value="sales" className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between text-xs text-zinc-600">
                <span>Gross Simulated Revenue</span>
                <DollarSign className="size-4 text-indigo-600" />
              </div>
              <p className="mt-2 font-mono text-2xl font-semibold text-zinc-900">
                {formatMoney(salesMetrics.grossCents)}
              </p>
            </div>
            <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between text-xs text-zinc-600">
                <span>Simulated Refunds</span>
                <RotateCcw className="size-4 text-rose-600" />
              </div>
              <p className="mt-2 font-mono text-2xl font-semibold text-rose-700">
                {formatMoney(salesMetrics.refundsCents)}
              </p>
            </div>
            <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between text-xs text-zinc-600">
                <span>Net Revenue</span>
                <CheckCircle2 className="size-4 text-emerald-600" />
              </div>
              <p className="mt-2 font-mono text-2xl font-semibold text-emerald-700">
                {formatMoney(salesMetrics.netCents)}
              </p>
            </div>
            <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between text-xs text-zinc-600">
                <span>Average Order Value</span>
                <Package className="size-4 text-sky-600" />
              </div>
              <p className="mt-2 font-mono text-2xl font-semibold text-zinc-900">
                {formatMoney(salesMetrics.aovCents)}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
            <section className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm xl:col-span-7">
              <h2 className="text-base font-semibold text-zinc-900">
                Daily Revenue Trend
              </h2>
              <div className="mt-4 h-72 w-full">
                <ResponsiveContainer width="100%" height={288} minWidth={0}>
                  <AreaChart data={salesMetrics.trendSeries}>
                    <defs>
                      <linearGradient id="repRevGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#4f46e5" stopOpacity={0.2} />
                        <stop offset="95%" stopColor="#4f46e5" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke="#e4e4e7" strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#71717a" }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: "#71717a" }} axisLine={false} tickLine={false} tickFormatter={(v: number) => `$${v}`} width={52} />
                    <Tooltip
                      formatter={(val) => [
                        formatMoney(Math.round(Number(val ?? 0) * 100)),
                        "Revenue",
                      ]}
                    />
                    <Area
                      type="monotone"
                      dataKey="revenueUsd"
                      stroke="#4f46e5"
                      strokeWidth={2}
                      fill="url(#repRevGrad)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm xl:col-span-5">
              <h2 className="text-base font-semibold text-zinc-900">
                Category Revenue Breakdown
              </h2>
              <div className="mt-4 h-48 w-full">
                <ResponsiveContainer width="100%" height={192} minWidth={0}>
                  <BarChart data={salesMetrics.categoryRows.slice(0, 6)}>
                    <CartesianGrid stroke="#e4e4e7" strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 10, fill: "#71717a" }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 10, fill: "#71717a" }} axisLine={false} tickLine={false} tickFormatter={(v: number) => `$${v}`} width={48} />
                    <Tooltip
                      formatter={(val) => [
                        formatMoney(Math.round(Number(val ?? 0) * 100)),
                        "Revenue",
                      ]}
                    />
                    <Bar dataKey="revenueUsd" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-4 overflow-hidden rounded-lg border border-zinc-200">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-zinc-50/70">
                      <TableHead className="text-xs">Category</TableHead>
                      <TableHead className="text-right text-xs">Units</TableHead>
                      <TableHead className="text-right text-xs">Revenue</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {salesMetrics.categoryRows.map((row) => (
                      <TableRow key={row.name} className="text-xs">
                        <TableCell className="font-medium text-zinc-900">
                          {row.name}
                        </TableCell>
                        <TableCell className="text-right font-mono">
                          {row.units}
                        </TableCell>
                        <TableCell className="text-right font-mono font-semibold">
                          {formatMoney(row.revenueCents)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </section>
          </div>
        </TabsContent>

        {/* Tab 2: Inventory Valuation */}
        <TabsContent value="inventory" className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between text-xs text-zinc-600">
                <span>Total Retail Value On Hand</span>
                <DollarSign className="size-4 text-emerald-600" />
              </div>
              <p className="mt-2 font-mono text-2xl font-semibold text-zinc-900">
                {formatMoney(inventoryMetrics.retailOnHandCents)}
              </p>
            </div>
            <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between text-xs text-zinc-600">
                <span>Reserved Stock Value</span>
                <Boxes className="size-4 text-sky-600" />
              </div>
              <p className="mt-2 font-mono text-2xl font-semibold text-zinc-900">
                {formatMoney(inventoryMetrics.reservedValueCents)}
              </p>
            </div>
            <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between text-xs text-zinc-600">
                <span>Low-Stock SKUs</span>
                <AlertTriangle className="size-4 text-amber-600" />
              </div>
              <p className="mt-2 font-mono text-2xl font-semibold text-amber-700">
                {inventoryMetrics.lowStockCount}
              </p>
            </div>
            <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between text-xs text-zinc-600">
                <span>Out-of-Stock SKUs</span>
                <AlertTriangle className="size-4 text-rose-600" />
              </div>
              <p className="mt-2 font-mono text-2xl font-semibold text-rose-700">
                {inventoryMetrics.outOfStockCount}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
            <section className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm xl:col-span-6">
              <h2 className="text-base font-semibold text-zinc-900">
                On Hand vs. Reserved by Warehouse
              </h2>
              <div className="mt-4 h-72 w-full">
                <ResponsiveContainer width="100%" height={288} minWidth={0}>
                  <BarChart data={inventoryMetrics.warehouseBars}>
                    <CartesianGrid stroke="#e4e4e7" strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="code" tick={{ fontSize: 11, fill: "#71717a" }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: "#71717a" }} axisLine={false} tickLine={false} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: "12px" }} />
                    <Bar dataKey="onHand" name="On Hand" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="reserved" name="Reserved" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm xl:col-span-6">
              <div className="border-b border-zinc-200 px-6 py-4">
                <h2 className="text-base font-semibold text-zinc-900">
                  At-Risk SKUs ({inventoryMetrics.atRiskRows.length})
                </h2>
              </div>
              <div className="max-h-80 overflow-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-zinc-50/70">
                      <TableHead className="px-5 text-xs">SKU</TableHead>
                      <TableHead className="text-xs">Product</TableHead>
                      <TableHead className="text-xs">Hub</TableHead>
                      <TableHead className="px-5 text-right text-xs">
                        Avail / Reorder
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {inventoryMetrics.atRiskRows.map((row) => (
                      <TableRow key={row.id} className="text-xs">
                        <TableCell className="px-5 font-mono font-semibold">
                          {row.sku}
                        </TableCell>
                        <TableCell className="max-w-xs truncate">
                          {row.productName}
                        </TableCell>
                        <TableCell className="font-mono">
                          {row.warehouseCode}
                        </TableCell>
                        <TableCell className="px-5 text-right font-mono font-semibold text-rose-700">
                          {row.available} / {row.reorderPoint}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </section>
          </div>
        </TabsContent>

        {/* Tab 3: Returns & RMA */}
        <TabsContent value="returns" className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
              <span className="text-xs font-medium text-zinc-600">
                Total RMAs
              </span>
              <p className="mt-2 font-mono text-2xl font-semibold text-zinc-900">
                {returnsMetrics.totalRmas}
              </p>
            </div>
            <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
              <span className="text-xs font-medium text-zinc-600">
                Return Rate
              </span>
              <p className="mt-2 font-mono text-2xl font-semibold text-zinc-900">
                {returnsMetrics.returnRatePct}%
              </p>
            </div>
            <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
              <span className="text-xs font-medium text-zinc-600">
                Total Simulated Refund Value
              </span>
              <p className="mt-2 font-mono text-2xl font-semibold text-zinc-900">
                {formatMoney(returnsMetrics.totalRefundValueCents)}
              </p>
            </div>
            <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
              <span className="text-xs font-medium text-zinc-600">
                Restocked Rate
              </span>
              <p className="mt-2 font-mono text-2xl font-semibold text-emerald-700">
                {returnsMetrics.restockedRatePct}%
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
            <section className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm xl:col-span-7">
              <h2 className="text-base font-semibold text-zinc-900">
                Top Return Reasons
              </h2>
              <div className="mt-4 h-72 w-full">
                <ResponsiveContainer width="100%" height={288} minWidth={0}>
                  <BarChart data={returnsMetrics.reasonBars} layout="vertical">
                    <CartesianGrid stroke="#e4e4e7" strokeDasharray="3 3" horizontal={false} />
                    <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: "#71717a" }} />
                    <YAxis type="category" dataKey="reason" width={150} tick={{ fontSize: 11, fill: "#3f3f46" }} />
                    <Tooltip />
                    <Bar dataKey="count" name="RMAs" fill="#6366f1" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm xl:col-span-5">
              <div className="border-b border-zinc-200 px-6 py-4">
                <h2 className="text-base font-semibold text-zinc-900">
                  Resolution Breakdown
                </h2>
              </div>
              <Table>
                <TableHeader>
                  <TableRow className="bg-zinc-50/70">
                    <TableHead className="px-6 text-xs">Resolution</TableHead>
                    <TableHead className="text-right text-xs">Count</TableHead>
                    <TableHead className="px-6 text-right text-xs">
                      Sim. Value
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {returnsMetrics.resolutionRows.map((row) => (
                    <TableRow key={row.label} className="text-xs">
                      <TableCell className="px-6 font-medium text-zinc-900">
                        {row.label}
                      </TableCell>
                      <TableCell className="text-right font-mono">
                        {row.count}
                      </TableCell>
                      <TableCell className="px-6 text-right font-mono font-semibold">
                        {formatMoney(row.cents)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </section>
          </div>
        </TabsContent>

        {/* Tab 4: Fulfillment & Carriers */}
        <TabsContent value="carriers" className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between text-xs text-zinc-600">
                <span>Total Shipments</span>
                <Truck className="size-4 text-indigo-600" />
              </div>
              <p className="mt-2 font-mono text-2xl font-semibold text-zinc-900">
                {carrierMetrics.total}
              </p>
            </div>
            <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
              <span className="text-xs font-medium text-zinc-600">
                Delivered Rate
              </span>
              <p className="mt-2 font-mono text-2xl font-semibold text-emerald-700">
                {carrierMetrics.deliveredRatePct}%
              </p>
            </div>
            <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
              <span className="text-xs font-medium text-zinc-600">
                Active In-Transit
              </span>
              <p className="mt-2 font-mono text-2xl font-semibold text-sky-700">
                {carrierMetrics.activeTransit}
              </p>
            </div>
            <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
              <span className="text-xs font-medium text-zinc-600">
                Delayed / Exceptions
              </span>
              <p className="mt-2 font-mono text-2xl font-semibold text-rose-700">
                {carrierMetrics.exceptions}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
            <section className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm xl:col-span-6">
              <h2 className="text-base font-semibold text-zinc-900">
                Shipment Volume by Carrier
              </h2>
              <div className="mt-4 h-72 w-full">
                <ResponsiveContainer width="100%" height={288} minWidth={0}>
                  <BarChart data={carrierMetrics.carrierRows}>
                    <CartesianGrid stroke="#e4e4e7" strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="carrier" tick={{ fontSize: 11, fill: "#71717a" }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#71717a" }} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: "12px" }} />
                    <Bar dataKey="delivered" name="Delivered" fill="#10b981" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="inTransit" name="In Transit" fill="#0ea5e9" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="exceptions" name="Exceptions" fill="#e11d48" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm xl:col-span-6">
              <div className="border-b border-zinc-200 px-6 py-4">
                <h2 className="text-base font-semibold text-zinc-900">
                  Carrier Status Matrix
                </h2>
              </div>
              <Table>
                <TableHeader>
                  <TableRow className="bg-zinc-50/70">
                    <TableHead className="px-6 text-xs">Carrier</TableHead>
                    <TableHead className="text-right text-xs">Total</TableHead>
                    <TableHead className="text-right text-xs">
                      Delivered
                    </TableHead>
                    <TableHead className="text-right text-xs">
                      In Transit
                    </TableHead>
                    <TableHead className="px-6 text-right text-xs">
                      Exceptions
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {carrierMetrics.carrierRows.map((row) => (
                    <TableRow key={row.carrier} className="text-xs">
                      <TableCell className="px-6 font-semibold text-zinc-900">
                        {row.carrier}
                      </TableCell>
                      <TableCell className="text-right font-mono">
                        {row.total}
                      </TableCell>
                      <TableCell className="text-right font-mono text-emerald-700">
                        {row.delivered}
                      </TableCell>
                      <TableCell className="text-right font-mono text-sky-700">
                        {row.inTransit}
                      </TableCell>
                      <TableCell className="px-6 text-right font-mono text-rose-700">
                        {row.exceptions}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </section>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
