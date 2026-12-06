"use client";

import * as React from "react";
import { toast } from "sonner";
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
import { useAuth } from "@/context/auth-context";
import { useInventory } from "@/context/inventory-context";
import { useOrders } from "@/context/orders-context";
import type { CarrierCode } from "@/types/commerce";

interface CreateShipmentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  preselectedOrderNumber?: string;
}

const CARRIERS: CarrierCode[] = ["UPS", "USPS", "FedEx", "DHL"];

export function CreateShipmentDialog({
  open,
  onOpenChange,
  preselectedOrderNumber,
}: CreateShipmentDialogProps) {
  const { currentUser } = useAuth();
  const { orders, createShipment } = useOrders();
  const { warehouses } = useInventory();

  const dispatchableOrders = React.useMemo(
    () =>
      orders.filter(
        (o) =>
          o.status !== "cancelled" &&
          o.items.some((item) => item.quantity - item.fulfilledQuantity > 0)
      ),
    [orders]
  );

  const [selectedOrderNumber, setSelectedOrderNumber] = React.useState(
    preselectedOrderNumber ?? dispatchableOrders[0]?.orderNumber ?? ""
  );
  const [carrier, setCarrier] = React.useState<CarrierCode>("UPS");
  const [warehouseId, setWarehouseId] = React.useState(
    warehouses.find((w) => w.isPrimary)?.id ?? warehouses[0]?.id ?? "wh-ewr"
  );
  const [trackingNumber, setTrackingNumber] = React.useState("");
  const [quantities, setQuantities] = React.useState<Record<string, number>>(
    {}
  );

  const activeOrderNumber = preselectedOrderNumber || selectedOrderNumber;
  const activeOrder = React.useMemo(
    () =>
      orders.find(
        (o) =>
          o.orderNumber.toUpperCase() === activeOrderNumber.toUpperCase()
      ) ?? null,
    [orders, activeOrderNumber]
  );

  // Sync remaining unshipped quantities cleanly when dialog opens or order changes
  React.useEffect(() => {
    if (!open || !activeOrder) return;
    const defaults: Record<string, number> = {};
    for (const item of activeOrder.items) {
      defaults[item.variantId] = Math.max(
        0,
        item.quantity - item.fulfilledQuantity
      );
    }
    const timer = window.setTimeout(() => {
      setQuantities(defaults);
      setTrackingNumber("");
    }, 0);
    return () => window.clearTimeout(timer);
  }, [open, activeOrder]);

  const unshippedItems = React.useMemo(() => {
    if (!activeOrder) return [];
    return activeOrder.items
      .map((item) => ({
        item,
        remaining: Math.max(0, item.quantity - item.fulfilledQuantity),
      }))
      .filter((entry) => entry.remaining > 0);
  }, [activeOrder]);

  const selectedUnitsCount = unshippedItems.reduce(
    (sum, entry) => sum + (quantities[entry.item.variantId] ?? 0),
    0
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrder) {
      toast.error("Select an order to ship.");
      return;
    }

    const itemsToShip = unshippedItems
      .map((entry) => ({
        variantId: entry.item.variantId,
        quantity: Math.min(
          entry.remaining,
          Math.max(0, Math.trunc(quantities[entry.item.variantId] ?? 0))
        ),
      }))
      .filter((i) => i.quantity > 0);

    if (itemsToShip.length === 0) {
      toast.error("Select at least 1 unshipped unit to create a shipment.");
      return;
    }

    const res = await createShipment(activeOrder.orderNumber, {
      carrier,
      warehouseId,
      trackingNumber: trackingNumber.trim() || undefined,
      items: itemsToShip,
      actorName: currentUser?.fullName ?? "Fulfillment Staff",
    });

    if (res.ok) {
      toast.success(`Shipment created for ${res.order.orderNumber}`, {
        description: `${res.shipment.carrier} · ${res.shipment.trackingNumber} (${res.order.fulfillmentStatus})`,
      });
      onOpenChange(false);
    } else {
      toast.error(res.error);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto p-6 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold text-zinc-900">
            Create Shipment (Full or Partial)
          </DialogTitle>
          <DialogDescription className="text-xs text-zinc-500">
            Allocate unshipped items to a carrier dispatch. Leave tracking
            number blank to auto-generate a realistic carrier code.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {!preselectedOrderNumber ? (
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700">
                Order with Unshipped Items
              </label>
              <Select
                value={activeOrderNumber}
                onValueChange={setSelectedOrderNumber}
              >
                <SelectTrigger className="w-full bg-white text-xs">
                  <SelectValue placeholder="Choose order" />
                </SelectTrigger>
                <SelectContent>
                  {dispatchableOrders.map((ord) => (
                    <SelectItem key={ord.id} value={ord.orderNumber}>
                      {ord.orderNumber} — {ord.customerName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : (
            <div className="rounded-lg border border-zinc-200 bg-zinc-50 px-3.5 py-2 text-xs">
              Order:{" "}
              <span className="font-mono font-semibold text-zinc-900">
                {preselectedOrderNumber}
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700">
                Carrier
              </label>
              <Select
                value={carrier}
                onValueChange={(v) => setCarrier(v as CarrierCode)}
              >
                <SelectTrigger className="w-full bg-white text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CARRIERS.map((c) => (
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700">
                Origin Warehouse
              </label>
              <Select value={warehouseId} onValueChange={setWarehouseId}>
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
            <label className="text-xs font-medium text-zinc-700">
              Tracking Number (Optional — auto-generated if blank)
            </label>
            <Input
              value={trackingNumber}
              onChange={(e) => setTrackingNumber(e.target.value)}
              placeholder="Auto-generate realistic carrier tracking"
              className="font-mono text-xs"
            />
          </div>

          {/* Unshipped Line Items Selector */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-zinc-700">
                Items to Dispatch ({selectedUnitsCount} units)
              </label>
              <button
                type="button"
                onClick={() => {
                  const allMax: Record<string, number> = {};
                  for (const entry of unshippedItems) {
                    allMax[entry.item.variantId] = entry.remaining;
                  }
                  setQuantities(allMax);
                }}
                className="text-xs font-medium text-indigo-600 hover:underline"
              >
                Ship All Remaining
              </button>
            </div>

            {unshippedItems.length === 0 ? (
              <p className="rounded-lg border border-zinc-200 bg-zinc-50 px-4 py-4 text-center text-xs text-zinc-500">
                All line items on this order are already dispatched.
              </p>
            ) : (
              <div className="divide-y divide-zinc-200 rounded-lg border border-zinc-200">
                {unshippedItems.map(({ item, remaining }) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-zinc-900">
                        {item.productName}
                      </p>
                      <p className="font-mono text-[11px] text-zinc-500">
                        {item.sku} · {remaining} unshipped of {item.quantity}
                      </p>
                    </div>
                    <Input
                      type="number"
                      min={0}
                      max={remaining}
                      value={quantities[item.variantId] ?? 0}
                      onChange={(e) => {
                        const val = Math.min(
                          remaining,
                          Math.max(0, Math.trunc(Number(e.target.value) || 0))
                        );
                        setQuantities((prev) => ({
                          ...prev,
                          [item.variantId]: val,
                        }));
                      }}
                      className="h-8 w-20 text-center font-mono text-xs"
                    />
                  </div>
                ))}
              </div>
            )}
          </div>

          <DialogFooter className="mt-2 bg-zinc-50 px-6 py-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="border-zinc-200"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={selectedUnitsCount <= 0}
              className="bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              Dispatch Shipment
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
