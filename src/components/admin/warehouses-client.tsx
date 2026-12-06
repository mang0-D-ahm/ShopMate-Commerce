"use client";

import {
  ArrowRight,
  Eye,
  MapPin,
  Pencil,
  Plus,
  Trash2,
  Warehouse as WarehouseIcon,
} from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { toast } from "sonner";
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
import { Switch } from "@/components/ui/switch";
import { useAuth } from "@/context/auth-context";
import { useInventory } from "@/context/inventory-context";
import { canWriteInventory } from "@/lib/commerce-rules";
import { US_STATES } from "@/lib/us-states";
import type { Warehouse } from "@/types/commerce";

export function WarehousesSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-24 w-full rounded-xl" />
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
        <Skeleton className="h-56 rounded-xl" />
        <Skeleton className="h-56 rounded-xl" />
        <Skeleton className="h-56 rounded-xl" />
      </div>
    </div>
  );
}

export function WarehousesClient() {
  const { currentUser } = useAuth();
  const {
    warehouses,
    inventoryLevels,
    createWarehouse,
    updateWarehouse,
    deleteWarehouse,
  } = useInventory();

  const canWrite = canWriteInventory(currentUser?.staffRole);

  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [editingWarehouse, setEditingWarehouse] =
    React.useState<Warehouse | null>(null);
  const [code, setCode] = React.useState("");
  const [name, setName] = React.useState("");
  const [city, setCity] = React.useState("");
  const [stateCode, setStateCode] = React.useState("NJ");
  const [isPrimary, setIsPrimary] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);

  const primaryCount = React.useMemo(
    () => warehouses.filter((w) => w.isPrimary).length,
    [warehouses]
  );

  const metricsByWarehouse = React.useMemo(() => {
    const map = new Map<
      string,
      { skus: number; onHand: number; reserved: number; lowStock: number }
    >();
    for (const wh of warehouses) {
      map.set(wh.id, { skus: 0, onHand: 0, reserved: 0, lowStock: 0 });
    }
    for (const lvl of inventoryLevels) {
      const agg = map.get(lvl.warehouseId);
      if (!agg) continue;
      const available = Math.max(0, lvl.onHand - lvl.reserved);
      agg.skus += 1;
      agg.onHand += lvl.onHand;
      agg.reserved += lvl.reserved;
      if (available <= lvl.reorderPoint) {
        agg.lowStock += 1;
      }
    }
    return map;
  }, [warehouses, inventoryLevels]);

  const openCreateDialog = () => {
    setEditingWarehouse(null);
    setCode("");
    setName("");
    setCity("");
    setStateCode("CA");
    setIsPrimary(false);
    setFormError(null);
    setDialogOpen(true);
  };

  const openEditDialog = (wh: Warehouse) => {
    setEditingWarehouse(wh);
    setCode(wh.code);
    setName(wh.name);
    setCity(wh.city);
    setStateCode(wh.state);
    setIsPrimary(wh.isPrimary);
    setFormError(null);
    setDialogOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!code.trim() || !name.trim() || !city.trim()) {
      setFormError("Warehouse code, name, and city are required.");
      return;
    }

    const payload = {
      code: code.trim().toUpperCase(),
      name: name.trim(),
      city: city.trim(),
      state: stateCode,
      isPrimary,
    };

    if (editingWarehouse) {
      const res = await updateWarehouse(editingWarehouse.id, payload);
      if (res.ok) {
        toast.success(`Updated warehouse ${res.data.code}`);
        setDialogOpen(false);
      } else {
        setFormError(res.error);
        toast.error(res.error);
      }
      return;
    }

    const res = await createWarehouse(payload);
    if (res.ok) {
      toast.success(`Created warehouse ${res.data.code}`);
      setDialogOpen(false);
    } else {
      setFormError(res.error);
      toast.error(res.error);
    }
  };

  const handleDelete = async (wh: Warehouse) => {
    const res = await deleteWarehouse(wh.id);
    if (res.ok) {
      toast.success(`Deleted warehouse ${wh.code}`);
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
            <strong>Read-Only Warehouses View:</strong> Your current staff role
            can inspect hub stock summaries. Creating, editing, or deleting
            warehouses requires Inventory, Store Manager, or Super Admin access.
          </span>
        </div>
      ) : null}

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
            Warehouses
          </h1>
          <p className="text-sm text-zinc-600">
            <strong className="font-mono text-zinc-900">
              {warehouses.length}
            </strong>{" "}
            total facilities ·{" "}
            <strong className="font-mono text-indigo-700">
              {primaryCount}
            </strong>{" "}
            primary US routing hubs
          </p>
        </div>

        {canWrite ? (
          <Button
            type="button"
            onClick={openCreateDialog}
            className="bg-indigo-600 text-xs text-white hover:bg-indigo-700"
          >
            <Plus className="size-3.5" />
            <span>Add Warehouse</span>
          </Button>
        ) : null}
      </div>

      {/* Warehouse Cards Grid */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
        {warehouses.map((wh) => {
          const metrics = metricsByWarehouse.get(wh.id) ?? {
            skus: 0,
            onHand: 0,
            reserved: 0,
            lowStock: 0,
          };

          return (
            <div
              key={wh.id}
              className="flex flex-col justify-between rounded-xl border border-zinc-200 bg-white p-5 shadow-sm"
            >
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="rounded border border-zinc-200 bg-zinc-50 px-2 py-0.5 font-mono text-xs font-semibold text-zinc-900">
                        {wh.code}
                      </span>
                      {wh.isPrimary ? (
                        <Badge className="border border-indigo-200 bg-indigo-50 text-[11px] font-medium text-indigo-700 hover:bg-indigo-50">
                          Primary Hub
                        </Badge>
                      ) : null}
                    </div>
                    <h2 className="pt-1 text-base font-semibold text-zinc-900">
                      {wh.name}
                    </h2>
                    <p className="flex items-center gap-1.5 text-xs text-zinc-500">
                      <MapPin className="size-3.5 text-zinc-400" />
                      <span>
                        {wh.city}, {wh.state} · United States
                      </span>
                    </p>
                  </div>

                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-zinc-200 bg-zinc-50 text-zinc-600">
                    <WarehouseIcon className="size-4" />
                  </span>
                </div>

                {/* Live 4-Metric Breakdown */}
                <div className="grid grid-cols-2 gap-2.5 rounded-lg border border-zinc-200 bg-zinc-50/70 p-3 text-xs">
                  <div>
                    <p className="text-zinc-500">SKUs Stocked</p>
                    <p className="mt-0.5 font-mono text-sm font-semibold text-zinc-900">
                      {metrics.skus}
                    </p>
                  </div>
                  <div>
                    <p className="text-zinc-500">Units On Hand</p>
                    <p className="mt-0.5 font-mono text-sm font-semibold text-zinc-900">
                      {metrics.onHand.toLocaleString()}
                    </p>
                  </div>
                  <div>
                    <p className="text-zinc-500">Reserved</p>
                    <p className="mt-0.5 font-mono text-sm font-semibold text-zinc-700">
                      {metrics.reserved.toLocaleString()}
                    </p>
                  </div>
                  <div>
                    <p className="text-zinc-500">Low-Stock Alerts</p>
                    <p
                      className={
                        metrics.lowStock > 0
                          ? "mt-0.5 font-mono text-sm font-semibold text-amber-700"
                          : "mt-0.5 font-mono text-sm font-semibold text-emerald-700"
                      }
                    >
                      {metrics.lowStock}
                    </p>
                  </div>
                </div>
              </div>

              <div className="mt-5 flex items-center justify-between gap-2 border-t border-zinc-100 pt-4">
                <Link
                  href={`/admin/inventory?warehouse=${wh.id}`}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-700"
                >
                  <span>View Stock</span>
                  <ArrowRight className="size-3.5" />
                </Link>

                {canWrite ? (
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => openEditDialog(wh)}
                      className="border-zinc-200 text-xs text-zinc-700"
                    >
                      <Pencil className="size-3" />
                      <span>Edit</span>
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      onClick={() => handleDelete(wh)}
                      aria-label={`Delete warehouse ${wh.code}`}
                      className="text-zinc-400 hover:text-rose-600"
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>

      {/* Create / Edit Warehouse Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="p-6 sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold text-zinc-900">
              {editingWarehouse ? "Edit Warehouse" : "Add US Warehouse"}
            </DialogTitle>
            <DialogDescription className="text-xs text-zinc-500">
              Configure fulfillment hub code, location, and primary order
              routing status.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-700">
                  Code <span className="text-rose-600">*</span>
                </label>
                <Input
                  value={code}
                  onChange={(e) => {
                    setCode(e.target.value.toUpperCase());
                    setFormError(null);
                  }}
                  placeholder="WH-NJ-01"
                  className="font-mono text-xs uppercase"
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <label className="text-xs font-medium text-zinc-700">
                  Warehouse Name <span className="text-rose-600">*</span>
                </label>
                <Input
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    setFormError(null);
                  }}
                  placeholder="Los Angeles Pacific Depot"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-700">
                  City <span className="text-rose-600">*</span>
                </label>
                <Input
                  value={city}
                  onChange={(e) => {
                    setCity(e.target.value);
                    setFormError(null);
                  }}
                  placeholder="Los Angeles"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-700">
                  US State <span className="text-rose-600">*</span>
                </label>
                <Select value={stateCode} onValueChange={setStateCode}>
                  <SelectTrigger className="w-full bg-white text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {US_STATES.map((st) => (
                      <SelectItem key={st.code} value={st.code}>
                        {st.code} — {st.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="flex items-center justify-between rounded-lg border border-zinc-200 bg-zinc-50 px-4 py-3">
              <div>
                <p className="text-xs font-semibold text-zinc-900">
                  Primary Routing Warehouse
                </p>
                <p className="text-[11px] text-zinc-500">
                  Prioritize this hub during automatic order allocation.
                </p>
              </div>
              <Switch checked={isPrimary} onCheckedChange={setIsPrimary} />
            </div>

            {formError ? (
              <p className="text-xs font-medium text-rose-600">{formError}</p>
            ) : null}

            <DialogFooter className="mt-2 bg-zinc-50 px-6 py-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
                className="border-zinc-200"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                className="bg-indigo-600 text-white hover:bg-indigo-700"
              >
                {editingWarehouse ? "Save Changes" : "Create Warehouse"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
