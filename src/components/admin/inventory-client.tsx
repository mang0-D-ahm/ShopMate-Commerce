"use client";

import { cn } from "cn";
import {
  AlertTriangle,
  ArrowLeftRight,
  Boxes,
  Eye,
  Info,
  PackageCheck,
  PackagePlus,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { useSearchParams } from "next/navigation";
import * as React from "react";
import { toast } from "sonner";
import { StatusBadge } from "@/components/shared/status-badge";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/context/auth-context";
import { useCatalog } from "@/context/catalog-context";
import { useInventory } from "@/context/inventory-context";
import { USERS } from "@/data/mock-db";
import { canWriteInventory } from "@/lib/commerce-rules";
import { formatDate } from "@/lib/format";
import type { InventoryMovementType } from "@/types/commerce";

type StockHealthFilter = "all" | "healthy" | "low_stock" | "out_of_stock";

const MOVEMENT_TYPES: InventoryMovementType[] = [
  "restock",
  "reserve",
  "release",
  "commit",
  "adjust",
  "transfer_in",
  "transfer_out",
  "return_restock",
];

function formatTimestampUtc(iso: string): string {
  const datePart = formatDate(iso);
  const timePart = iso.includes("T") ? iso.slice(11, 16) : "";
  return timePart ? `${datePart} · ${timePart} UTC` : datePart;
}

export function InventorySkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-24 w-full rounded-xl" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
      </div>
      <Skeleton className="h-96 w-full rounded-xl" />
    </div>
  );
}

export function InventoryClient() {
  const searchParams = useSearchParams();
  const initialWarehouse = searchParams.get("warehouse") ?? "all";
  const initialQuery = searchParams.get("q") ?? "";

  const { currentUser } = useAuth();
  const { products } = useCatalog();
  const {
    warehouses,
    inventoryLevels,
    movements,
    adjustStock,
    updateReorderPoint,
    transferStock,
  } = useInventory();

  const canWrite = canWriteInventory(currentUser?.staffRole);

  // Filters: Stock Levels tab
  const [stockSearch, setStockSearch] = React.useState(initialQuery);
  const [warehouseFilter, setWarehouseFilter] = React.useState(initialWarehouse);
  const [healthFilter, setHealthFilter] =
    React.useState<StockHealthFilter>("all");

  // Filters: Movement Ledger tab
  const [ledgerSearch, setLedgerSearch] = React.useState("");
  const [ledgerWarehouseFilter, setLedgerWarehouseFilter] =
    React.useState(initialWarehouse);
  const [ledgerTypeFilter, setLedgerTypeFilter] = React.useState<string>("all");

  // Adjust Dialog state
  const [adjustOpen, setAdjustOpen] = React.useState(false);
  const [adjVariantId, setAdjVariantId] = React.useState("");
  const [adjWarehouseId, setAdjWarehouseId] = React.useState("");
  const [adjType, setAdjType] = React.useState<
    "restock" | "adjust" | "return_restock"
  >("restock");
  const [adjDelta, setAdjDelta] = React.useState("10");
  const [adjReason, setAdjReason] = React.useState("");

  // Transfer Dialog state
  const [transferOpen, setTransferOpen] = React.useState(false);
  const [trfVariantId, setTrfVariantId] = React.useState("");
  const [trfFromWhId, setTrfFromWhId] = React.useState("");
  const [trfToWhId, setTrfToWhId] = React.useState("");
  const [trfQuantity, setTrfQuantity] = React.useState("5");
  const [trfReason, setTrfReason] = React.useState("");

  // Reorder Point Dialog state
  const [reorderOpen, setReorderOpen] = React.useState(false);
  const [rpVariantId, setRpVariantId] = React.useState("");
  const [rpWarehouseId, setRpWarehouseId] = React.useState("");
  const [rpValue, setRpValue] = React.useState("10");

  // Lookup maps
  const variantsById = React.useMemo(() => {
    const map = new Map<
      string,
      {
        variantId: string;
        sku: string;
        variantTitle: string;
        productName: string;
      }
    >();
    for (const product of products) {
      for (const variant of product.variants) {
        map.set(variant.id, {
          variantId: variant.id,
          sku: variant.sku,
          variantTitle: variant.title,
          productName: product.name,
        });
      }
    }
    return map;
  }, [products]);

  const allVariantOptions = React.useMemo(
    () =>
      Array.from(variantsById.values()).sort((a, b) =>
        a.sku.localeCompare(b.sku)
      ),
    [variantsById]
  );

  const warehousesById = React.useMemo(
    () => new Map(warehouses.map((w) => [w.id, w])),
    [warehouses]
  );

  const usersById = React.useMemo(
    () => new Map(USERS.map((u) => [u.id, u.fullName])),
    []
  );

  // Enriched Stock Rows + KPIs
  const { enrichedLevels, kpis } = React.useMemo(() => {
    let totalOnHand = 0;
    let totalReserved = 0;
    let alertCount = 0;

    const rows = [];
    for (const lvl of inventoryLevels) {
      const available = Math.max(0, lvl.onHand - lvl.reserved);
      totalOnHand += lvl.onHand;
      totalReserved += lvl.reserved;
      const isOut = available === 0;
      const isLow = !isOut && available <= lvl.reorderPoint;
      if (isOut || isLow) alertCount += 1;

      const vInfo = variantsById.get(lvl.variantId);
      const warehouse = warehousesById.get(lvl.warehouseId);

      rows.push({
        ...lvl,
        available,
        health: isOut
          ? ("out_of_stock" as const)
          : isLow
            ? ("low_stock" as const)
            : ("healthy" as const),
        productName: vInfo?.productName ?? "Unknown Product",
        variantTitle: vInfo?.variantTitle ?? "",
        sku: vInfo?.sku ?? lvl.variantId,
        warehouseCode: warehouse?.code ?? lvl.warehouseId,
        warehouseLocation: warehouse
          ? `${warehouse.city}, ${warehouse.state}`
          : "",
      });
    }

    return {
      enrichedLevels: rows.sort(
        (a, b) => a.available - b.available || a.sku.localeCompare(b.sku)
      ),
      kpis: {
        rowCount: rows.length,
        totalOnHand,
        totalReserved,
        alertCount,
      },
    };
  }, [inventoryLevels, variantsById, warehousesById]);

  const filteredStockRows = React.useMemo(() => {
    const q = stockSearch.trim().toLowerCase();
    return enrichedLevels.filter((row) => {
      if (warehouseFilter !== "all" && row.warehouseId !== warehouseFilter) {
        return false;
      }
      if (healthFilter !== "all" && row.health !== healthFilter) {
        return false;
      }
      if (q) {
        const haystack =
          `${row.productName} ${row.variantTitle} ${row.sku} ${row.warehouseCode}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [enrichedLevels, warehouseFilter, healthFilter, stockSearch]);

  const filteredMovements = React.useMemo(() => {
    const q = ledgerSearch.trim().toLowerCase();
    return movements.filter((mov) => {
      if (
        ledgerWarehouseFilter !== "all" &&
        mov.warehouseId !== ledgerWarehouseFilter
      ) {
        return false;
      }
      if (ledgerTypeFilter !== "all" && mov.type !== ledgerTypeFilter) {
        return false;
      }
      if (q) {
        const vInfo = variantsById.get(mov.variantId);
        const haystack = `${vInfo?.sku ?? ""} ${vInfo?.productName ?? ""} ${mov.reason} ${mov.referenceId ?? ""}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [
    movements,
    ledgerWarehouseFilter,
    ledgerTypeFilter,
    ledgerSearch,
    variantsById,
  ]);

  // Adjust Dialog calculations
  const adjCurrentLevel = React.useMemo(
    () =>
      inventoryLevels.find(
        (lvl) =>
          lvl.variantId === adjVariantId && lvl.warehouseId === adjWarehouseId
      ) ?? null,
    [inventoryLevels, adjVariantId, adjWarehouseId]
  );
  const adjCurrentOnHand = adjCurrentLevel?.onHand ?? 0;
  const adjCurrentReserved = adjCurrentLevel?.reserved ?? 0;
  const adjCurrentAvailable = Math.max(0, adjCurrentOnHand - adjCurrentReserved);
  const parsedAdjDelta = Number(adjDelta);
  const adjValidDelta =
    adjDelta.trim() !== "" &&
    !Number.isNaN(parsedAdjDelta) &&
    Math.trunc(parsedAdjDelta) !== 0;
  const adjPreviewOnHand = adjValidDelta
    ? adjCurrentOnHand + Math.trunc(parsedAdjDelta)
    : adjCurrentOnHand;
  const adjPreviewInvalid =
    adjPreviewOnHand < 0 || adjPreviewOnHand < adjCurrentReserved;

  // Transfer Dialog calculations
  const trfSourceLevel = React.useMemo(
    () =>
      inventoryLevels.find(
        (lvl) =>
          lvl.variantId === trfVariantId && lvl.warehouseId === trfFromWhId
      ) ?? null,
    [inventoryLevels, trfVariantId, trfFromWhId]
  );
  const trfSourceAvailable = trfSourceLevel
    ? Math.max(0, trfSourceLevel.onHand - trfSourceLevel.reserved)
    : 0;
  const parsedTrfQty = Math.trunc(Number(trfQuantity));
  const trfInvalid =
    !trfVariantId ||
    !trfFromWhId ||
    !trfToWhId ||
    trfFromWhId === trfToWhId ||
    Number.isNaN(parsedTrfQty) ||
    parsedTrfQty <= 0 ||
    parsedTrfQty > trfSourceAvailable;

  // Handlers
  const openAdjustDialog = (variantId?: string, warehouseId?: string) => {
    const fallbackRow = enrichedLevels[0];
    setAdjVariantId(variantId ?? fallbackRow?.variantId ?? "");
    setAdjWarehouseId(
      warehouseId ??
        (warehouseFilter !== "all"
          ? warehouseFilter
          : fallbackRow?.warehouseId ?? warehouses[0]?.id ?? "")
    );
    setAdjType("restock");
    setAdjDelta("10");
    setAdjReason("");
    setAdjustOpen(true);
  };

  const openTransferDialog = (variantId?: string, fromWhId?: string) => {
    const stockedRow =
      enrichedLevels.find((r) => r.available > 0) ?? enrichedLevels[0];
    const resolvedVar = variantId ?? stockedRow?.variantId ?? "";
    const resolvedFrom = fromWhId ?? stockedRow?.warehouseId ?? warehouses[0]?.id ?? "";
    const otherWh =
      warehouses.find((w) => w.id !== resolvedFrom)?.id ?? warehouses[0]?.id ?? "";

    setTrfVariantId(resolvedVar);
    setTrfFromWhId(resolvedFrom);
    setTrfToWhId(otherWh);
    setTrfQuantity("5");
    setTrfReason("");
    setTransferOpen(true);
  };

  const openReorderDialog = (
    variantId: string,
    warehouseId: string,
    currentPoint: number
  ) => {
    setRpVariantId(variantId);
    setRpWarehouseId(warehouseId);
    setRpValue(String(currentPoint));
    setReorderOpen(true);
  };

  const handleAdjustSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjValidDelta || adjPreviewInvalid) return;

    const res = await adjustStock({
      variantId: adjVariantId,
      warehouseId: adjWarehouseId,
      type: adjType,
      quantityDelta: Math.trunc(parsedAdjDelta),
      reason: adjReason,
      actorName: currentUser?.fullName ?? "Staff Operator",
      actorId: currentUser?.id,
    });

    if (res.ok) {
      const sku = variantsById.get(adjVariantId)?.sku ?? adjVariantId;
      toast.success(`Adjusted stock for ${sku}`, {
        description: `New On Hand: ${res.data.onHand} units`,
      });
      setAdjustOpen(false);
    } else {
      toast.error(res.error);
    }
  };

  const handleTransferSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (trfInvalid) return;

    const res = await transferStock({
      variantId: trfVariantId,
      fromWarehouseId: trfFromWhId,
      toWarehouseId: trfToWhId,
      quantity: parsedTrfQty,
      reason: trfReason,
      actorName: currentUser?.fullName ?? "Staff Operator",
      actorId: currentUser?.id,
    });

    if (res.ok) {
      const sku = variantsById.get(trfVariantId)?.sku ?? trfVariantId;
      const fromCode = warehousesById.get(trfFromWhId)?.code ?? trfFromWhId;
      const toCode = warehousesById.get(trfToWhId)?.code ?? trfToWhId;
      toast.success(`Transferred ${parsedTrfQty} units of ${sku}`, {
        description: `${fromCode} → ${toCode} (paired ledger entries recorded)`,
      });
      setTransferOpen(false);
    } else {
      toast.error(res.error);
    }
  };

  const handleReorderSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Math.trunc(Number(rpValue));
    const res = await updateReorderPoint({
      variantId: rpVariantId,
      warehouseId: rpWarehouseId,
      reorderPoint: num,
    });
    if (res.ok) {
      const sku = variantsById.get(rpVariantId)?.sku ?? rpVariantId;
      toast.success(`Updated reorder point for ${sku} to ${res.data.reorderPoint}`);
      setReorderOpen(false);
    } else {
      toast.error(res.error);
    }
  };

  return (
    <div className="space-y-6">
      {!canWrite ? (
        <div className="flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <Eye className="size-4 shrink-0 text-amber-700" />
          <span>
            <strong>Read-Only Inventory View:</strong> Your current staff role
            can search stock levels and inspect the append-only ledger. Stock
            adjustments, transfers, and reorder thresholds require Inventory,
            Store Manager, or Super Admin access.
          </span>
        </div>
      ) : null}

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
            Inventory Management
          </h1>
          <p className="text-sm text-zinc-600">
            Monitor warehouse availability, prevent overselling below reserved
            units, and audit every stock movement.
          </p>
        </div>

        {canWrite ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => openTransferDialog()}
              className="border-zinc-200 text-xs text-zinc-700"
            >
              <ArrowLeftRight className="size-3.5" />
              <span>Transfer Stock</span>
            </Button>
            <Button
              type="button"
              onClick={() => openAdjustDialog()}
              className="bg-indigo-600 text-xs text-white hover:bg-indigo-700"
            >
              <PackagePlus className="size-3.5" />
              <span>+ Adjust Stock</span>
            </Button>
          </div>
        ) : null}
      </div>

      {/* 4 Compact Summary KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-600">
              Tracked SKU-Warehouse Rows
            </span>
            <Boxes className="size-4 text-indigo-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-zinc-900">
            {kpis.rowCount}
          </p>
          <p className="mt-0.5 text-xs text-zinc-500">
            Across {warehouses.length} US hubs
          </p>
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-600">
              Total Units On Hand
            </span>
            <PackageCheck className="size-4 text-emerald-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-zinc-900">
            {kpis.totalOnHand.toLocaleString()}
          </p>
          <p className="mt-0.5 text-xs text-zinc-500">
            Physical warehouse stock
          </p>
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-600">
              Total Reserved
            </span>
            <SlidersHorizontal className="size-4 text-sky-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-zinc-900">
            {kpis.totalReserved.toLocaleString()}
          </p>
          <p className="mt-0.5 text-xs text-zinc-500">
            Held for active open orders
          </p>
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-600">
              Low / Out of Stock Alerts
            </span>
            <AlertTriangle className="size-4 text-amber-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-rose-700">
            {kpis.alertCount}
          </p>
          <p className="mt-0.5 text-xs text-zinc-500">
            Available at or below reorder point
          </p>
        </div>
      </div>

      {/* Tabbed Workspace */}
      <Tabs defaultValue="levels" className="space-y-5">
        <TabsList className="h-auto flex-wrap rounded-xl border border-zinc-200 bg-white p-1.5 shadow-sm">
          <TabsTrigger
            value="levels"
            className="rounded-lg px-4 py-2 text-xs font-medium data-[state=active]:bg-indigo-600 data-[state=active]:text-white data-active:bg-indigo-600 data-active:text-white"
          >
            Stock Levels ({filteredStockRows.length})
          </TabsTrigger>
          <TabsTrigger
            value="ledger"
            className="rounded-lg px-4 py-2 text-xs font-medium data-[state=active]:bg-indigo-600 data-[state=active]:text-white data-active:bg-indigo-600 data-active:text-white"
          >
            Movement Ledger ({filteredMovements.length})
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: Stock Levels */}
        <TabsContent value="levels" className="space-y-4">
          {/* Compact h-9 Filter Toolbar */}
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-zinc-200 bg-white p-4 shadow-sm md:grid-cols-12">
            <div className="relative md:col-span-5">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" />
              <Input
                value={stockSearch}
                onChange={(e) => setStockSearch(e.target.value)}
                placeholder="Search product name or SKU..."
                className="h-9 pl-9 pr-8 text-sm"
              />
              {stockSearch ? (
                <button
                  type="button"
                  onClick={() => setStockSearch("")}
                  aria-label="Clear stock search"
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 text-zinc-400 hover:text-zinc-700"
                >
                  <X className="size-3.5" />
                </button>
              ) : null}
            </div>

            <div className="md:col-span-4">
              <Select
                value={warehouseFilter}
                onValueChange={setWarehouseFilter}
              >
                <SelectTrigger className="h-9 w-full bg-white text-xs">
                  <SelectValue placeholder="All Warehouses" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Warehouses</SelectItem>
                  {warehouses.map((wh) => (
                    <SelectItem key={wh.id} value={wh.id}>
                      {wh.code} — {wh.city}, {wh.state}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="md:col-span-3">
              <Select
                value={healthFilter}
                onValueChange={(v) => setHealthFilter(v as StockHealthFilter)}
              >
                <SelectTrigger className="h-9 w-full bg-white text-xs">
                  <SelectValue placeholder="Stock Health" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Stock Health</SelectItem>
                  <SelectItem value="healthy">Healthy (In Stock)</SelectItem>
                  <SelectItem value="low_stock">Low Stock</SelectItem>
                  <SelectItem value="out_of_stock">Out of Stock</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="border-zinc-200 bg-zinc-50/70 hover:bg-zinc-50/70">
                    <TableHead className="px-5 text-xs font-semibold text-zinc-600">
                      Product &amp; Variant
                    </TableHead>
                    <TableHead className="text-xs font-semibold text-zinc-600">
                      SKU
                    </TableHead>
                    <TableHead className="text-xs font-semibold text-zinc-600">
                      Warehouse
                    </TableHead>
                    <TableHead className="text-right text-xs font-semibold text-zinc-600">
                      On Hand
                    </TableHead>
                    <TableHead className="text-right text-xs font-semibold text-zinc-600">
                      Reserved
                    </TableHead>
                    <TableHead className="text-right text-xs font-semibold text-zinc-600">
                      Available
                    </TableHead>
                    <TableHead className="text-right text-xs font-semibold text-zinc-600">
                      Reorder Pt
                    </TableHead>
                    <TableHead className="text-xs font-semibold text-zinc-600">
                      Status
                    </TableHead>
                    {canWrite ? (
                      <TableHead className="px-5 text-right text-xs font-semibold text-zinc-600">
                        Actions
                      </TableHead>
                    ) : null}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredStockRows.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={canWrite ? 9 : 8}
                        className="py-12 text-center text-sm text-zinc-500"
                      >
                        No stock rows match your current filters.
                      </TableCell>
                    </TableRow>
                  ) : (
                    filteredStockRows.map((row) => (
                      <TableRow
                        key={row.id}
                        className="border-zinc-200 text-[13px]"
                      >
                        <TableCell className="max-w-xs px-5 py-3">
                          <p className="truncate font-medium text-zinc-900">
                            {row.productName}
                          </p>
                          <p className="truncate text-xs text-zinc-500">
                            {row.variantTitle}
                          </p>
                        </TableCell>

                        <TableCell className="font-mono text-xs font-semibold text-zinc-800">
                          {row.sku}
                        </TableCell>

                        <TableCell>
                          <p className="font-mono text-xs font-medium text-zinc-800">
                            {row.warehouseCode}
                          </p>
                          <p className="text-[11px] text-zinc-500">
                            {row.warehouseLocation}
                          </p>
                        </TableCell>

                        <TableCell className="text-right font-mono text-zinc-700">
                          {row.onHand}
                        </TableCell>

                        <TableCell className="text-right font-mono text-zinc-500">
                          {row.reserved}
                        </TableCell>

                        <TableCell
                          className={cn(
                            "text-right font-mono font-semibold",
                            row.available === 0
                              ? "text-rose-700"
                              : row.health === "low_stock"
                                ? "text-amber-700"
                                : "text-emerald-700"
                          )}
                        >
                          {row.available}
                        </TableCell>

                        <TableCell className="text-right font-mono text-zinc-600">
                          {row.reorderPoint}
                        </TableCell>

                        <TableCell>
                          <StatusBadge
                            status={
                              row.health === "out_of_stock"
                                ? "failed"
                                : row.health === "low_stock"
                                  ? "pending"
                                  : "active"
                            }
                            label={
                              row.health === "out_of_stock"
                                ? "Out of Stock"
                                : row.health === "low_stock"
                                  ? "Low Stock"
                                  : "In Stock"
                            }
                          />
                        </TableCell>

                        {canWrite ? (
                          <TableCell className="px-5 text-right">
                            <div className="flex items-center justify-end gap-1">
                              <Button
                                type="button"
                                variant="outline"
                                size="xs"
                                onClick={() =>
                                  openAdjustDialog(
                                    row.variantId,
                                    row.warehouseId
                                  )
                                }
                                className="border-zinc-200 text-xs"
                              >
                                Adjust
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="xs"
                                disabled={row.available <= 0}
                                onClick={() =>
                                  openTransferDialog(
                                    row.variantId,
                                    row.warehouseId
                                  )
                                }
                                className="border-zinc-200 text-xs"
                              >
                                Transfer
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="xs"
                                onClick={() =>
                                  openReorderDialog(
                                    row.variantId,
                                    row.warehouseId,
                                    row.reorderPoint
                                  )
                                }
                                className="text-xs text-zinc-600 hover:text-indigo-600"
                              >
                                Reorder Pt
                              </Button>
                            </div>
                          </TableCell>
                        ) : null}
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </div>
        </TabsContent>

        {/* Tab 2: Append-Only Movement Ledger */}
        <TabsContent value="ledger" className="space-y-4">
          <div className="flex items-center gap-2.5 rounded-xl border border-indigo-200 bg-indigo-50/70 px-4 py-3 text-xs text-indigo-950">
            <Info className="size-4 shrink-0 text-indigo-600" />
            <span>
              <strong>Append-Only Audit Ledger:</strong> Every restock, manual
              adjustment, reservation, and inter-warehouse transfer appends an
              immutable ledger entry for compliance and cycle-count traceability.
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 rounded-xl border border-zinc-200 bg-white p-4 shadow-sm md:grid-cols-12">
            <div className="relative md:col-span-5">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" />
              <Input
                value={ledgerSearch}
                onChange={(e) => setLedgerSearch(e.target.value)}
                placeholder="Search SKU, reason, or reference ID..."
                className="h-9 pl-9 pr-8 text-sm"
              />
              {ledgerSearch ? (
                <button
                  type="button"
                  onClick={() => setLedgerSearch("")}
                  aria-label="Clear ledger search"
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 text-zinc-400 hover:text-zinc-700"
                >
                  <X className="size-3.5" />
                </button>
              ) : null}
            </div>

            <div className="md:col-span-4">
              <Select
                value={ledgerWarehouseFilter}
                onValueChange={setLedgerWarehouseFilter}
              >
                <SelectTrigger className="h-9 w-full bg-white text-xs">
                  <SelectValue placeholder="All Warehouses" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Warehouses</SelectItem>
                  {warehouses.map((wh) => (
                    <SelectItem key={wh.id} value={wh.id}>
                      {wh.code} — {wh.city}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="md:col-span-3">
              <Select
                value={ledgerTypeFilter}
                onValueChange={setLedgerTypeFilter}
              >
                <SelectTrigger className="h-9 w-full bg-white text-xs">
                  <SelectValue placeholder="Movement Type" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Movement Types</SelectItem>
                  {MOVEMENT_TYPES.map((t) => (
                    <SelectItem key={t} value={t}>
                      {t}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="border-zinc-200 bg-zinc-50/70 hover:bg-zinc-50/70">
                    <TableHead className="px-5 text-xs font-semibold text-zinc-600">
                      Timestamp
                    </TableHead>
                    <TableHead className="text-xs font-semibold text-zinc-600">
                      Type
                    </TableHead>
                    <TableHead className="text-xs font-semibold text-zinc-600">
                      Product &amp; SKU
                    </TableHead>
                    <TableHead className="text-xs font-semibold text-zinc-600">
                      Warehouse
                    </TableHead>
                    <TableHead className="text-right text-xs font-semibold text-zinc-600">
                      Qty Delta
                    </TableHead>
                    <TableHead className="text-xs font-semibold text-zinc-600">
                      Actor
                    </TableHead>
                    <TableHead className="px-5 text-xs font-semibold text-zinc-600">
                      Reason
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredMovements.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={7}
                        className="py-12 text-center text-sm text-zinc-500"
                      >
                        No movement ledger records match your filters.
                      </TableCell>
                    </TableRow>
                  ) : (
                    filteredMovements.map((mov) => {
                      const vInfo = variantsById.get(mov.variantId);
                      const wh = warehousesById.get(mov.warehouseId);
                      const actor =
                        mov.actorName ??
                        (mov.actorId === "system"
                          ? "System"
                          : mov.actorId
                            ? usersById.get(mov.actorId) ?? mov.actorId
                            : "System");
                      const isPositive = mov.quantityDelta > 0;

                      return (
                        <TableRow
                          key={mov.id}
                          className="border-zinc-200 text-[13px]"
                        >
                          <TableCell className="whitespace-nowrap px-5 text-xs text-zinc-600">
                            {formatTimestampUtc(mov.createdAt)}
                          </TableCell>
                          <TableCell>
                            <StatusBadge status={mov.type} />
                          </TableCell>
                          <TableCell>
                            <p className="max-w-xs truncate font-medium text-zinc-900">
                              {vInfo?.productName ?? mov.variantId}
                            </p>
                            <p className="font-mono text-[11px] text-zinc-500">
                              {vInfo?.sku ?? mov.variantId}
                            </p>
                          </TableCell>
                          <TableCell className="font-mono text-xs font-medium text-zinc-800">
                            {wh?.code ?? mov.warehouseId}
                          </TableCell>
                          <TableCell
                            className={cn(
                              "text-right font-mono text-xs font-semibold",
                              isPositive ? "text-emerald-700" : "text-rose-700"
                            )}
                          >
                            {isPositive
                              ? `+${mov.quantityDelta}`
                              : mov.quantityDelta}
                          </TableCell>
                          <TableCell className="text-xs text-zinc-700">
                            {actor}
                          </TableCell>
                          <TableCell className="max-w-xs px-5 text-xs text-zinc-600">
                            <span>{mov.reason}</span>
                            {mov.referenceId ? (
                              <span className="ml-1.5 rounded border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 font-mono text-[10px] text-zinc-600">
                                {mov.referenceId}
                              </span>
                            ) : null}
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </div>
          </div>
        </TabsContent>
      </Tabs>

      {/* Adjust Stock Dialog */}
      <Dialog open={adjustOpen} onOpenChange={setAdjustOpen}>
        <DialogContent className="p-6 sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold text-zinc-900">
              Adjust Warehouse Stock
            </DialogTitle>
            <DialogDescription className="text-xs text-zinc-500">
              Applies an atomic stock change and appends an immutable movement
              ledger entry.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleAdjustSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700">
                SKU / Variant
              </label>
              <Select value={adjVariantId} onValueChange={setAdjVariantId}>
                <SelectTrigger className="w-full bg-white text-xs">
                  <SelectValue placeholder="Choose SKU" />
                </SelectTrigger>
                <SelectContent>
                  {allVariantOptions.map((v) => (
                    <SelectItem key={v.variantId} value={v.variantId}>
                      <span className="font-mono">{v.sku}</span> —{" "}
                      {v.productName} ({v.variantTitle})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-700">
                  Warehouse
                </label>
                <Select
                  value={adjWarehouseId}
                  onValueChange={setAdjWarehouseId}
                >
                  <SelectTrigger className="w-full bg-white text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {warehouses.map((wh) => (
                      <SelectItem key={wh.id} value={wh.id}>
                        {wh.code} — {wh.city}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-700">
                  Movement Type
                </label>
                <Select
                  value={adjType}
                  onValueChange={(v) =>
                    setAdjType(v as "restock" | "adjust" | "return_restock")
                  }
                >
                  <SelectTrigger className="w-full bg-white text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="restock">Restock (+)</SelectItem>
                    <SelectItem value="adjust">
                      Cycle Count Adjust (+/-)
                    </SelectItem>
                    <SelectItem value="return_restock">
                      Return Restock (+)
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Live Stock Snapshot + Post-Adjustment Preview */}
            <div className="grid grid-cols-4 gap-2 rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-center text-xs">
              <div>
                <p className="text-zinc-500">Current</p>
                <p className="font-mono text-sm font-semibold text-zinc-900">
                  {adjCurrentOnHand}
                </p>
              </div>
              <div>
                <p className="text-zinc-500">Reserved</p>
                <p className="font-mono text-sm font-semibold text-zinc-700">
                  {adjCurrentReserved}
                </p>
              </div>
              <div>
                <p className="text-zinc-500">Available</p>
                <p className="font-mono text-sm font-semibold text-emerald-700">
                  {adjCurrentAvailable}
                </p>
              </div>
              <div>
                <p className="text-zinc-500">New On Hand</p>
                <p
                  className={cn(
                    "font-mono text-sm font-semibold",
                    adjPreviewInvalid ? "text-rose-700" : "text-indigo-700"
                  )}
                >
                  {adjPreviewOnHand}
                </p>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700">
                Quantity Delta (signed integer e.g. 25 or -3){" "}
                <span className="text-rose-600">*</span>
              </label>
              <Input
                type="number"
                step="1"
                value={adjDelta}
                onChange={(e) => setAdjDelta(e.target.value)}
                className="font-mono"
              />
              {adjPreviewInvalid ? (
                <p className="text-xs font-medium text-rose-600">
                  Invalid move: New On Hand ({adjPreviewOnHand}) cannot be less
                  than Reserved ({adjCurrentReserved}).
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700">
                Reason / Reference <span className="text-rose-600">*</span>
              </label>
              <Input
                value={adjReason}
                onChange={(e) => setAdjReason(e.target.value)}
                placeholder="e.g., PO-2026-901 supplier receipt or cycle count audit"
              />
            </div>

            <DialogFooter className="mt-2 bg-zinc-50 px-6 py-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setAdjustOpen(false)}
                className="border-zinc-200"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={
                  !adjValidDelta || adjPreviewInvalid || !adjReason.trim()
                }
                className="bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                Apply Stock Adjustment
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Transfer Stock Dialog */}
      <Dialog open={transferOpen} onOpenChange={setTransferOpen}>
        <DialogContent className="p-6 sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold text-zinc-900">
              Transfer Stock Between Warehouses
            </DialogTitle>
            <DialogDescription className="text-xs text-zinc-500">
              Deducts from source warehouse On Hand and appends paired{" "}
              <span className="font-mono">transfer_out</span> and{" "}
              <span className="font-mono">transfer_in</span> ledger records.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleTransferSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700">
                SKU / Variant
              </label>
              <Select value={trfVariantId} onValueChange={setTrfVariantId}>
                <SelectTrigger className="w-full bg-white text-xs">
                  <SelectValue placeholder="Choose SKU" />
                </SelectTrigger>
                <SelectContent>
                  {allVariantOptions.map((v) => (
                    <SelectItem key={v.variantId} value={v.variantId}>
                      <span className="font-mono">{v.sku}</span> —{" "}
                      {v.productName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-700">
                  Source Warehouse
                </label>
                <Select value={trfFromWhId} onValueChange={setTrfFromWhId}>
                  <SelectTrigger className="w-full bg-white text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {warehouses.map((wh) => {
                      const lvl = inventoryLevels.find(
                        (l) =>
                          l.variantId === trfVariantId &&
                          l.warehouseId === wh.id
                      );
                      const avail = lvl
                        ? Math.max(0, lvl.onHand - lvl.reserved)
                        : 0;
                      return (
                        <SelectItem key={wh.id} value={wh.id}>
                          {wh.code} ({avail} avail)
                        </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-700">
                  Destination Warehouse
                </label>
                <Select value={trfToWhId} onValueChange={setTrfToWhId}>
                  <SelectTrigger className="w-full bg-white text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {warehouses.map((wh) => (
                      <SelectItem key={wh.id} value={wh.id}>
                        {wh.code} — {wh.city}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label className="font-medium text-zinc-700">
                  Transfer Quantity <span className="text-rose-600">*</span>
                </label>
                <span className="font-mono text-zinc-500">
                  Max available: {trfSourceAvailable}
                </span>
              </div>
              <Input
                type="number"
                min={1}
                max={Math.max(1, trfSourceAvailable)}
                value={trfQuantity}
                onChange={(e) => setTrfQuantity(e.target.value)}
                className="font-mono"
              />
              {trfFromWhId === trfToWhId ? (
                <p className="text-xs font-medium text-rose-600">
                  Source and destination warehouses must be different.
                </p>
              ) : parsedTrfQty > trfSourceAvailable ? (
                <p className="text-xs font-medium text-rose-600">
                  Cannot transfer more than {trfSourceAvailable} available units.
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700">
                Transfer Reason / Note <span className="text-rose-600">*</span>
              </label>
              <Input
                value={trfReason}
                onChange={(e) => setTrfReason(e.target.value)}
                placeholder="e.g., Rebalance West Coast stock for holiday demand"
              />
            </div>

            <DialogFooter className="mt-2 bg-zinc-50 px-6 py-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setTransferOpen(false)}
                className="border-zinc-200"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={trfInvalid || !trfReason.trim()}
                className="bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                Execute Transfer
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Reorder Point Dialog */}
      <Dialog open={reorderOpen} onOpenChange={setReorderOpen}>
        <DialogContent className="p-6 sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold text-zinc-900">
              Update Reorder Point
            </DialogTitle>
            <DialogDescription className="text-xs text-zinc-500">
              Trigger low-stock alerts when available stock reaches this
              threshold for{" "}
              <span className="font-mono font-semibold text-zinc-800">
                {variantsById.get(rpVariantId)?.sku}
              </span>
              .
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleReorderSubmit} className="space-y-4">
            <Input
              type="number"
              min={0}
              step={1}
              value={rpValue}
              onChange={(e) => setRpValue(e.target.value)}
              className="font-mono"
            />
            <DialogFooter className="mt-2 bg-zinc-50 px-6 py-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setReorderOpen(false)}
                className="border-zinc-200"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                className="bg-indigo-600 text-white hover:bg-indigo-700"
              >
                Save Threshold
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
