"use client";

import {
  Eye,
  Play,
  Plus,
  Search,
  Send,
  Truck,
  X,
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useAuth } from "@/context/auth-context";
import { useInventory } from "@/context/inventory-context";
import { useOrders } from "@/context/orders-context";
import { canTransitionOrdersAndShipments } from "@/lib/commerce-rules";
import { formatDate, formatStatusLabel } from "@/lib/format";
import {
  ALL_SHIPMENT_STATUSES,
  DEFAULT_SHIPMENT_DESCRIPTIONS,
  getNextShipmentStep,
} from "@/lib/simulated-carrier";
import type { CarrierCode, Shipment, ShipmentStatus } from "@/types/commerce";

const CARRIERS: CarrierCode[] = ["USPS", "UPS", "FedEx", "DHL"];

export function AdminShipmentsSkeleton() {
  return (
    <div className="space-y-5">
      <Skeleton className="h-24 w-full rounded-xl" />
      <Skeleton className="h-14 w-full rounded-xl" />
      <Skeleton className="h-96 w-full rounded-xl" />
    </div>
  );
}

export function AdminShipmentsClient() {
  const { currentUser } = useAuth();
  const { orders, shipments, addShipmentTrackingEvent } = useOrders();
  const { warehouses } = useInventory();

  const [searchQuery, setSearchQuery] = React.useState("");
  const [carrierFilter, setCarrierFilter] = React.useState("all");
  const [statusFilter, setStatusFilter] = React.useState("all");
  const [createOpen, setCreateOpen] = React.useState(false);

  // Log Custom Event Dialog state
  const [eventShipment, setEventShipment] = React.useState<Shipment | null>(
    null
  );
  const [eventStatus, setEventStatus] =
    React.useState<ShipmentStatus>("in_transit");
  const [eventLocation, setEventLocation] = React.useState("");
  const [eventDescription, setEventDescription] = React.useState("");

  const canShip = canTransitionOrdersAndShipments(currentUser?.staffRole);
  const actorName = currentUser?.fullName ?? "Fulfillment Staff";

  const ordersById = React.useMemo(
    () => new Map(orders.map((o) => [o.id, o])),
    [orders]
  );

  const warehousesById = React.useMemo(
    () => new Map(warehouses.map((w) => [w.id, w])),
    [warehouses]
  );

  const filteredShipments = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return shipments.filter((s) => {
      if (carrierFilter !== "all" && s.carrier !== carrierFilter) return false;
      if (statusFilter !== "all" && s.status !== statusFilter) return false;
      if (q) {
        const haystack =
          `${s.trackingNumber} ${s.orderNumber} ${s.carrier}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [shipments, carrierFilter, statusFilter, searchQuery]);

  const handleAdvanceTracking = async (shipment: Shipment) => {
    const wh = warehousesById.get(shipment.warehouseId);
    const linkedOrder = ordersById.get(shipment.orderId);
    const origin = wh ? `${wh.city}, ${wh.state}` : "Origin Hub";
    const dest = linkedOrder
      ? `${linkedOrder.shippingAddressSnapshot.city}, ${linkedOrder.shippingAddressSnapshot.state}`
      : "Destination Metro Hub";

    const step = getNextShipmentStep(
      shipment.status,
      shipment.carrier,
      origin,
      dest
    );
    if (!step) {
      toast.info("Shipment is already in a terminal status.");
      return;
    }

    const res = await addShipmentTrackingEvent(shipment.orderNumber, shipment.id, {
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
    const linkedOrder = ordersById.get(shipment.orderId);
    setEventShipment(shipment);
    setEventStatus("delayed");
    setEventLocation(
      linkedOrder
        ? `${linkedOrder.shippingAddressSnapshot.city}, ${linkedOrder.shippingAddressSnapshot.state}`
        : "Regional Carrier Hub"
    );
    setEventDescription(DEFAULT_SHIPMENT_DESCRIPTIONS.delayed);
  };

  const handleCustomEventSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eventShipment) return;
    const res = await addShipmentTrackingEvent(
      eventShipment.orderNumber,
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
        `Logged ${formatStatusLabel(eventStatus)} for ${eventShipment.trackingNumber}`
      );
      setEventShipment(null);
    } else {
      toast.error(res.error);
    }
  };

  return (
    <div className="space-y-5">
      {!canShip ? (
        <div className="flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <Eye className="size-4 shrink-0 text-amber-700" />
          <span>
            <strong>Read-Only Shipments View:</strong> Creating dispatches and
            advancing carrier tracking requires Fulfillment, Store Manager, or
            Super Admin access.
          </span>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
            Shipments &amp; Tracking
          </h1>
          <p className="text-sm text-zinc-600">
            Monitor{" "}
            <strong className="font-mono text-zinc-900">
              {shipments.length}
            </strong>{" "}
            carrier dispatches across US hubs and simulate live carrier scan
            events.
          </p>
        </div>

        {canShip ? (
          <Button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="bg-indigo-600 text-xs text-white hover:bg-indigo-700"
          >
            <Plus className="size-3.5" />
            <span>Create Shipment</span>
          </Button>
        ) : null}
      </div>

      {/* Filter Toolbar */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-zinc-200 bg-white p-4 shadow-sm md:grid-cols-12">
        <div className="relative md:col-span-5">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search tracking number or SM-XXXXXX..."
            className="h-9 pl-9 pr-8 text-sm"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label="Clear shipment search"
              className="absolute top-1/2 right-2.5 -translate-y-1/2 text-zinc-400 hover:text-zinc-700"
            >
              <X className="size-3.5" />
            </button>
          ) : null}
        </div>

        <div className="md:col-span-3">
          <Select value={carrierFilter} onValueChange={setCarrierFilter}>
            <SelectTrigger className="h-9 w-full bg-white text-xs">
              <SelectValue placeholder="Carrier" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Carriers</SelectItem>
              {CARRIERS.map((c) => (
                <SelectItem key={c} value={c}>
                  {c}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="md:col-span-4">
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="h-9 w-full bg-white text-xs">
              <SelectValue placeholder="Shipment Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Shipment Statuses</SelectItem>
              {ALL_SHIPMENT_STATUSES.map((st) => (
                <SelectItem key={st} value={st}>
                  {formatStatusLabel(st)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {filteredShipments.length === 0 ? (
        <div className="rounded-xl border border-zinc-200 bg-white px-6 py-16 text-center shadow-sm">
          <Truck className="mx-auto size-10 text-zinc-300" />
          <h2 className="mt-3 text-base font-semibold text-zinc-900">
            No shipments match your filters
          </h2>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setSearchQuery("");
              setCarrierFilter("all");
              setStatusFilter("all");
            }}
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
                    Tracking Number
                  </TableHead>
                  <TableHead className="text-xs font-semibold text-zinc-600">
                    Order
                  </TableHead>
                  <TableHead className="text-xs font-semibold text-zinc-600">
                    Carrier
                  </TableHead>
                  <TableHead className="text-right text-xs font-semibold text-zinc-600">
                    Units
                  </TableHead>
                  <TableHead className="text-xs font-semibold text-zinc-600">
                    Status
                  </TableHead>
                  <TableHead className="text-xs font-semibold text-zinc-600">
                    Latest Scan / Location
                  </TableHead>
                  {canShip ? (
                    <TableHead className="px-5 text-right text-xs font-semibold text-zinc-600">
                      Actions
                    </TableHead>
                  ) : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredShipments.map((shipment) => {
                  const unitCount = shipment.items.reduce(
                    (sum, i) => sum + i.quantity,
                    0
                  );
                  const latestEvent =
                    shipment.events[shipment.events.length - 1];
                  const canAdvance =
                    shipment.status !== "delivered" &&
                    shipment.status !== "returned_to_sender";

                  return (
                    <TableRow
                      key={shipment.id}
                      className="border-zinc-200 text-[13px]"
                    >
                      <TableCell className="px-5 font-mono text-xs font-semibold text-zinc-900">
                        {shipment.trackingNumber}
                      </TableCell>
                      <TableCell className="font-mono text-xs font-semibold">
                        <Link
                          href={`/admin/orders/${shipment.orderNumber}`}
                          className="text-indigo-600 hover:underline"
                        >
                          {shipment.orderNumber}
                        </Link>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant="outline"
                          className="border-zinc-200 bg-zinc-50 text-[11px] font-medium text-zinc-700"
                        >
                          {shipment.carrier}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs text-zinc-700">
                        {unitCount}
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={shipment.status} />
                      </TableCell>
                      <TableCell className="max-w-xs">
                        {latestEvent ? (
                          <div>
                            <p className="truncate text-xs font-medium text-zinc-800">
                              {latestEvent.location}
                            </p>
                            <p className="truncate text-[11px] text-zinc-500">
                              {formatDate(latestEvent.occurredAt)} ·{" "}
                              {latestEvent.description}
                            </p>
                          </div>
                        ) : (
                          <span className="text-xs text-zinc-400">—</span>
                        )}
                      </TableCell>
                      {canShip ? (
                        <TableCell className="px-5 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {canAdvance ? (
                              <Button
                                type="button"
                                variant="outline"
                                size="xs"
                                onClick={() => handleAdvanceTracking(shipment)}
                                className="border-indigo-200 bg-indigo-50 text-xs text-indigo-700 hover:bg-indigo-100"
                              >
                                <Play className="size-3" />
                                <span>Advance Tracking</span>
                              </Button>
                            ) : null}
                            <Button
                              type="button"
                              variant="outline"
                              size="xs"
                              onClick={() => openCustomEventDialog(shipment)}
                              className="border-zinc-200 text-xs text-zinc-700"
                            >
                              Log Custom Event
                            </Button>
                          </div>
                        </TableCell>
                      ) : null}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      <CreateShipmentDialog open={createOpen} onOpenChange={setCreateOpen} />

      <Dialog
        open={Boolean(eventShipment)}
        onOpenChange={(open) => {
          if (!open) setEventShipment(null);
        }}
      >
        <DialogContent className="p-6 sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold text-zinc-900">
              Log Custom Carrier Event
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
                Status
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
                placeholder="Austin, TX"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700">
                Description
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
                <span>Log Event</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
