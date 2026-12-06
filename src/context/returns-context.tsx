"use client";

import * as React from "react";
import { useInventory } from "@/context/inventory-context";
import { useOrders } from "@/context/orders-context";
import { RETURN_REQUESTS } from "@/data/mock-db";
import { useIsHydrated } from "@/hooks/use-hydrated";
import {
  apiGet,
  apiPost,
  getErrorMessage,
  IS_API_MODE,
} from "@/lib/api-client";
import { canTransitionReturnStatus } from "@/lib/commerce-rules";
import { generateTrackingNumber } from "@/lib/simulated-carrier";
import type {
  CarrierCode,
  Order,
  OrderItem,
  RefundStatus,
  ReturnItem,
  ReturnRequest,
  ReturnStatus,
  ReturnTimelineEvent,
} from "@/types/commerce";

const RETURNS_STORAGE_KEY = "shopmate_returns_v1";
const RETURN_WINDOW_DAYS = 30;
// Deterministic reference date matching mock-db snapshot for SSR/hydration stability
const MOCK_REFERENCE_NOW_MS = Date.parse("2026-11-25T12:00:00Z");

const EMPTY_LOCAL_RETURNS: ReturnRequest[] = [];
const SEEDED_RETURNS_SORTED: ReturnRequest[] = [...RETURN_REQUESTS].sort(
  (a, b) => b.createdAt.localeCompare(a.createdAt)
);

type Listener = () => void;
const listeners = new Set<Listener>();

let cachedRaw: string | null = null;
let cachedLocalReturns: ReturnRequest[] = EMPTY_LOCAL_RETURNS;

function emitReturnsChange() {
  for (const listener of listeners) {
    listener();
  }
}

function readLocalReturnsSnapshot(): ReturnRequest[] {
  if (typeof window === "undefined") {
    return EMPTY_LOCAL_RETURNS;
  }
  try {
    const raw = window.localStorage.getItem(RETURNS_STORAGE_KEY);
    if (raw === cachedRaw) {
      return cachedLocalReturns;
    }
    if (!raw) {
      cachedRaw = raw;
      cachedLocalReturns = EMPTY_LOCAL_RETURNS;
      return cachedLocalReturns;
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      cachedRaw = raw;
      cachedLocalReturns = EMPTY_LOCAL_RETURNS;
      return cachedLocalReturns;
    }
    const valid = parsed.filter(
      (entry): entry is ReturnRequest =>
        Boolean(entry) &&
        typeof entry === "object" &&
        typeof (entry as ReturnRequest).id === "string" &&
        typeof (entry as ReturnRequest).rmaNumber === "string"
    );
    cachedRaw = raw;
    cachedLocalReturns = valid;
    return cachedLocalReturns;
  } catch {
    cachedRaw = null;
    cachedLocalReturns = EMPTY_LOCAL_RETURNS;
    return EMPTY_LOCAL_RETURNS;
  }
}

function writeLocalReturnsSnapshot(nextReturns: ReturnRequest[]) {
  if (typeof window === "undefined") {
    return;
  }
  try {
    const serialized = JSON.stringify(nextReturns);
    cachedRaw = serialized;
    cachedLocalReturns = nextReturns;
    window.localStorage.setItem(RETURNS_STORAGE_KEY, serialized);
    emitReturnsChange();
  } catch {
    // Ignore storage errors cleanly
  }
}

function subscribeToReturns(listener: Listener): () => void {
  listeners.add(listener);
  if (typeof window === "undefined") {
    return () => {
      listeners.delete(listener);
    };
  }
  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === RETURNS_STORAGE_KEY) {
      listener();
    }
  };
  window.addEventListener("storage", handleStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", handleStorage);
  };
}

function getServerReturnsSnapshot(): ReturnRequest[] {
  return EMPTY_LOCAL_RETURNS;
}

function mergeReturnsList(localReturns: ReturnRequest[]): ReturnRequest[] {
  const byNumber = new Map<string, ReturnRequest>();
  for (const seeded of RETURN_REQUESTS) {
    byNumber.set(seeded.rmaNumber.toUpperCase(), seeded);
  }
  for (const local of localReturns) {
    byNumber.set(local.rmaNumber.toUpperCase(), local);
  }
  return Array.from(byNumber.values()).sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt)
  );
}

function upsertLocalReturn(
  currentLocal: ReturnRequest[],
  updated: ReturnRequest
): ReturnRequest[] {
  const key = updated.rmaNumber.toUpperCase();
  const exists = currentLocal.some((r) => r.rmaNumber.toUpperCase() === key);
  return exists
    ? currentLocal.map((r) => (r.rmaNumber.toUpperCase() === key ? updated : r))
    : [updated, ...currentLocal];
}

export interface EligibleOrderItemInfo {
  orderItem: OrderItem;
  remainingQuantity: number;
}

export interface EligibleReturnOrder {
  order: Order;
  deliveredAt: string;
  daysRemaining: number;
  eligibleItems: EligibleOrderItemInfo[];
}

export interface CreateReturnRequestInput {
  order: Order;
  customerId: string;
  customerName: string;
  customerEmail?: string;
  items: { orderItem: OrderItem; quantity: number }[];
  reason: string;
  preferredResolution: "refund" | "exchange";
  customerNotes?: string;
}

export type ReturnMutationResult =
  | { ok: true; returnRequest: ReturnRequest }
  | { ok: false; error: string };

export interface TransitionReturnInput {
  actorName: string;
  note?: string;
  carrier?: CarrierCode;
  trackingNumber?: string;
}

export interface RecordReturnInspectionInput {
  condition: "resellable" | "damaged" | "not_eligible";
  notes: string;
  outcome: "refund_pending" | "exchanged" | "rejected";
  restockWarehouseId?: string;
  actorName: string;
}

export interface ProcessSimulatedRefundInput {
  refundStatus: Extract<RefundStatus, "processed" | "failed" | "cancelled">;
  amountCents: number;
  actorName: string;
  note?: string;
}

export interface ReturnsContextValue {
  returns: ReturnRequest[];
  getCustomerReturns: (
    customerId: string,
    customerEmail?: string
  ) => ReturnRequest[];
  getReturnByNumber: (rmaNumber: string) => ReturnRequest | null;
  getEligibleOrdersForReturn: (
    customerOrders: Order[]
  ) => EligibleReturnOrder[];
  createReturnRequest: (
    input: CreateReturnRequestInput
  ) => Promise<ReturnMutationResult>;
  transitionReturnStatus: (
    rmaNumber: string,
    nextStatus: ReturnStatus,
    input: TransitionReturnInput
  ) => Promise<ReturnMutationResult>;
  recordReturnInspection: (
    rmaNumber: string,
    input: RecordReturnInspectionInput
  ) => Promise<ReturnMutationResult>;
  processSimulatedRefund: (
    rmaNumber: string,
    input: ProcessSimulatedRefundInput
  ) => Promise<ReturnMutationResult>;
  reloadReturns: () => Promise<void>;
}

type BackendReturnShape = Omit<ReturnRequest, "timeline"> & {
  timeline?: ReturnTimelineEvent[];
  activityLog?: ReturnTimelineEvent[];
};

function mapBackendReturn(raw: BackendReturnShape): ReturnRequest {
  return {
    ...raw,
    timeline: raw.timeline ?? raw.activityLog ?? [],
  };
}

const ReturnsContext = React.createContext<ReturnsContextValue | null>(null);

function resolveDeliveredTimestamp(order: Order): string {
  const deliveredEntry = [...order.statusHistory]
    .reverse()
    .find((entry) => entry.status === "delivered");
  return deliveredEntry?.createdAt ?? order.updatedAt ?? order.createdAt;
}

function computeRemainingReturnableItems(
  order: Order,
  allReturns: ReturnRequest[]
): EligibleOrderItemInfo[] {
  const nonRejectedRmas = allReturns.filter(
    (r) =>
      r.orderNumber.toUpperCase() === order.orderNumber.toUpperCase() &&
      r.status !== "rejected"
  );

  const alreadyReturnedByOrderItem = new Map<string, number>();
  for (const rma of nonRejectedRmas) {
    for (const item of rma.items) {
      alreadyReturnedByOrderItem.set(
        item.orderItemId,
        (alreadyReturnedByOrderItem.get(item.orderItemId) ?? 0) + item.quantity
      );
    }
  }

  const eligibleItems: EligibleOrderItemInfo[] = [];
  for (const orderItem of order.items) {
    const alreadyReturned = alreadyReturnedByOrderItem.get(orderItem.id) ?? 0;
    const remainingQuantity = Math.max(0, orderItem.quantity - alreadyReturned);
    if (remainingQuantity > 0) {
      eligibleItems.push({ orderItem, remainingQuantity });
    }
  }
  return eligibleItems;
}

function computeEligibleOrders(
  customerOrders: Order[],
  allReturns: ReturnRequest[]
): EligibleReturnOrder[] {
  const eligible: EligibleReturnOrder[] = [];

  for (const order of customerOrders) {
    if (order.status !== "delivered") continue;

    const deliveredAt = resolveDeliveredTimestamp(order);
    const deliveredMs = Date.parse(deliveredAt);
    if (Number.isNaN(deliveredMs)) continue;

    const referenceNowMs = Math.max(MOCK_REFERENCE_NOW_MS, deliveredMs);
    const daysElapsed = Math.floor(
      (referenceNowMs - deliveredMs) / (1000 * 60 * 60 * 24)
    );
    const daysRemaining = RETURN_WINDOW_DAYS - daysElapsed;

    if (daysRemaining <= 0) continue;

    const eligibleItems = computeRemainingReturnableItems(order, allReturns);
    if (eligibleItems.length === 0) continue;

    eligible.push({
      order,
      deliveredAt,
      daysRemaining,
      eligibleItems,
    });
  }

  return eligible;
}

function generateNextRmaNumber(existingReturns: ReturnRequest[]): string {
  const existing = new Set(
    existingReturns.map((r) => r.rmaNumber.toUpperCase())
  );
  let seq = 10016;
  while (existing.has(`RMA-${seq}`)) {
    seq += 1;
  }
  return `RMA-${seq}`;
}

export function ReturnsProvider({ children }: { children: React.ReactNode }) {
  const { warehouses, adjustStock, reloadInventory } = useInventory();
  const { getOrderByNumber, syncOrderReturnSettlement, reloadOrders } =
    useOrders();

  const localReturns = React.useSyncExternalStore(
    subscribeToReturns,
    readLocalReturnsSnapshot,
    getServerReturnsSnapshot
  );

  const [apiReturns, setApiReturns] = React.useState<ReturnRequest[]>([]);

  const reloadReturns = React.useCallback(async () => {
    if (!IS_API_MODE) return;
    const isAdminRoute =
      typeof window !== "undefined" &&
      window.location.pathname.startsWith("/admin");

    try {
      if (isAdminRoute) {
        const list = await apiGet<BackendReturnShape[]>("/v1/admin/returns", {
          realm: "admin",
        });
        setApiReturns(
          list
            .map(mapBackendReturn)
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        );
      } else {
        const list = await apiGet<BackendReturnShape[]>("/v1/account/returns", {
          realm: "customer",
        });
        setApiReturns(
          list
            .map(mapBackendReturn)
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        );
      }
    } catch {
      setApiReturns([]);
    }
  }, []);

  React.useEffect(() => {
    if (!IS_API_MODE) return;
    const timer = window.setTimeout(() => {
      void reloadReturns();
    }, 0);
    const handleAuthChanged = () => {
      void reloadReturns();
    };
    window.addEventListener("shopmate:auth-changed", handleAuthChanged);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("shopmate:auth-changed", handleAuthChanged);
    };
  }, [reloadReturns]);

  const returns = React.useMemo<ReturnRequest[]>(
    () => (IS_API_MODE ? apiReturns : mergeReturnsList(localReturns)),
    [apiReturns, localReturns]
  );

  const getCustomerReturns = React.useCallback(
    (customerId: string, customerEmail?: string): ReturnRequest[] => {
      const normalizedEmail = customerEmail?.trim().toLowerCase();
      return returns.filter(
        (rma) =>
          rma.customerId === customerId ||
          (normalizedEmail &&
            rma.customerEmail?.toLowerCase() === normalizedEmail)
      );
    },
    [returns]
  );

  const getReturnByNumber = React.useCallback(
    (rmaNumber: string): ReturnRequest | null => {
      const normalized = rmaNumber.trim().toUpperCase();
      if (!normalized) return null;
      return (
        returns.find((r) => r.rmaNumber.toUpperCase() === normalized) ?? null
      );
    },
    [returns]
  );

  const getEligibleOrdersForReturn = React.useCallback(
    (customerOrders: Order[]): EligibleReturnOrder[] => {
      return computeEligibleOrders(customerOrders, returns);
    },
    [returns]
  );

  const createReturnRequest = React.useCallback(
    async (input: CreateReturnRequestInput): Promise<ReturnMutationResult> => {
      if (input.order.status !== "delivered") {
        return {
          ok: false,
          error: "Only delivered orders are eligible for a return request.",
        };
      }
      if (input.items.length === 0) {
        return {
          ok: false,
          error: "Select at least one item to return.",
        };
      }

      if (IS_API_MODE) {
        try {
          const created = await apiPost<BackendReturnShape>(
            "/v1/account/returns",
            {
              orderNumber: input.order.orderNumber,
              reason: input.reason,
              preferredResolution: input.preferredResolution,
              customerNotes: input.customerNotes?.trim() || null,
              items: input.items.map((sel) => ({
                orderItemId: sel.orderItem.id,
                quantity: sel.quantity,
                reasonDetail: input.customerNotes?.trim() || null,
              })),
            },
            { realm: "customer" }
          );
          const mapped = mapBackendReturn(created);
          setApiReturns((prev) => [mapped, ...prev]);
          return { ok: true, returnRequest: mapped };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to create return request."),
          };
        }
      }

      const currentLocal = readLocalReturnsSnapshot();
      const allExisting = mergeReturnsList(currentLocal);

      const remainingMap = new Map(
        computeRemainingReturnableItems(input.order, allExisting).map(
          (entry) => [entry.orderItem.id, entry.remainingQuantity]
        )
      );

      const returnItems: ReturnItem[] = [];
      for (const sel of input.items) {
        const remaining = remainingMap.get(sel.orderItem.id) ?? 0;
        if (sel.quantity <= 0 || sel.quantity > remaining) {
          return {
            ok: false,
            error: `Invalid quantity for ${sel.orderItem.productName} (${remaining} remaining eligible).`,
          };
        }
        returnItems.push({
          orderItemId: sel.orderItem.id,
          variantId: sel.orderItem.variantId,
          sku: sel.orderItem.sku,
          productName: sel.orderItem.productName,
          quantity: sel.quantity,
          unitPriceCents: sel.orderItem.unitPriceCents,
          reasonDetail: input.customerNotes?.trim() || undefined,
        });
      }

      const refundAmountCents = returnItems.reduce(
        (sum, item) => sum + item.unitPriceCents * item.quantity,
        0
      );
      const rmaNumber = generateNextRmaNumber(allExisting);
      const nowIso = new Date().toISOString();

      const startingEvent: ReturnTimelineEvent = {
        id: `rt-${rmaNumber}-1`,
        status: "requested",
        note: `Return requested (${input.preferredResolution === "exchange" ? "Exchange preferred" : "Simulated refund"}) — ${input.reason}`,
        actorName: input.customerName,
        createdAt: nowIso,
      };

      const newReturn: ReturnRequest = {
        id: `rma-${rmaNumber.toLowerCase()}`,
        rmaNumber,
        orderId: input.order.id,
        orderNumber: input.order.orderNumber,
        customerId: input.customerId,
        customerName: input.customerName,
        customerEmail: input.customerEmail,
        reason: input.reason,
        preferredResolution: input.preferredResolution,
        customerNotes: input.customerNotes?.trim() || undefined,
        status: "requested",
        items: returnItems,
        refundAmountCents,
        refundStatus: "pending",
        resolutionNote:
          input.preferredResolution === "exchange"
            ? "Exchange requested — pending support review."
            : "Pending review prior to prepaid label issuance.",
        timeline: [startingEvent],
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      writeLocalReturnsSnapshot([newReturn, ...currentLocal]);
      return { ok: true, returnRequest: newReturn };
    },
    []
  );

  const transitionReturnStatus = React.useCallback(
    async (
      rmaNumber: string,
      nextStatus: ReturnStatus,
      input: TransitionReturnInput
    ): Promise<ReturnMutationResult> => {
      const normalized = rmaNumber.trim().toUpperCase();

      if (IS_API_MODE) {
        try {
          const updated = await apiPost<BackendReturnShape>(
            `/v1/admin/returns/${encodeURIComponent(normalized)}/transition`,
            {
              status: nextStatus,
              note: input.note?.trim() || "",
              carrier: input.carrier || "UPS",
            },
            { realm: "admin" }
          );
          const mapped = mapBackendReturn(updated);
          setApiReturns((prev) =>
            prev.map((r) =>
              r.rmaNumber.toUpperCase() === normalized ? mapped : r
            )
          );
          return { ok: true, returnRequest: mapped };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to transition RMA status."),
          };
        }
      }

      const currentLocal = readLocalReturnsSnapshot();
      const target =
        mergeReturnsList(currentLocal).find(
          (r) => r.rmaNumber.toUpperCase() === normalized
        ) ?? null;

      if (!target) {
        return { ok: false, error: `Return ${rmaNumber} not found.` };
      }

      if (!canTransitionReturnStatus(target.status, nextStatus)) {
        return {
          ok: false,
          error: `Cannot transition RMA from "${target.status}" to "${nextStatus}".`,
        };
      }

      const nowIso = new Date().toISOString();
      const cleanNote = input.note?.trim();

      let nextLabel = target.returnLabel;
      if (nextStatus === "label_issued") {
        const carrier: CarrierCode = input.carrier ?? "UPS";
        const trackingNumber =
          input.trackingNumber?.trim() ||
          generateTrackingNumber(carrier, Date.now() + target.items.length);
        const primaryWh = warehouses.find((w) => w.isPrimary) ?? warehouses[0];
        nextLabel = {
          carrier,
          trackingNumber,
          destinationWarehouse: primaryWh
            ? `${primaryWh.code} · ${primaryWh.name}`
            : "EWR-01 · Newark East Fulfillment Center",
          issuedAt: nowIso,
        };
      }

      const timelineEntry: ReturnTimelineEvent = {
        id: `rt-${target.rmaNumber}-${Date.now()}`,
        status: nextStatus,
        note:
          cleanNote ||
          (nextStatus === "label_issued" && nextLabel
            ? `Prepaid ${nextLabel.carrier} return label issued (${nextLabel.trackingNumber})`
            : `RMA status transitioned from ${target.status} → ${nextStatus}`),
        actorName: input.actorName,
        createdAt: nowIso,
      };

      const existingTimeline = target.timeline ?? [
        {
          id: `rt-${target.rmaNumber}-seed`,
          status: target.status,
          note: target.resolutionNote || target.reason,
          actorName: target.customerName,
          createdAt: target.createdAt,
        },
      ];

      const updated: ReturnRequest = {
        ...target,
        status: nextStatus,
        returnLabel: nextLabel,
        resolutionNote: cleanNote || target.resolutionNote,
        refundStatus:
          nextStatus === "rejected" ? "cancelled" : target.refundStatus,
        timeline: [...existingTimeline, timelineEntry],
        updatedAt: nowIso,
      };

      writeLocalReturnsSnapshot(upsertLocalReturn(currentLocal, updated));
      return { ok: true, returnRequest: updated };
    },
    [warehouses]
  );

  const recordReturnInspection = React.useCallback(
    async (
      rmaNumber: string,
      input: RecordReturnInspectionInput
    ): Promise<ReturnMutationResult> => {
      const normalized = rmaNumber.trim().toUpperCase();
      const notes = input.notes.trim();
      if (!notes) {
        return {
          ok: false,
          error: "Enter inspection findings before saving outcome.",
        };
      }

      if (IS_API_MODE) {
        try {
          const updated = await apiPost<BackendReturnShape>(
            `/v1/admin/returns/${encodeURIComponent(normalized)}/inspect`,
            {
              condition: input.condition,
              outcome: input.outcome,
              notes,
              restockWarehouseId:
                input.condition === "resellable"
                  ? input.restockWarehouseId ?? null
                  : null,
            },
            { realm: "admin" }
          );
          const mapped = mapBackendReturn(updated);
          setApiReturns((prev) =>
            prev.map((r) =>
              r.rmaNumber.toUpperCase() === normalized ? mapped : r
            )
          );
          void reloadInventory();
          return { ok: true, returnRequest: mapped };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to record return inspection."),
          };
        }
      }

      const currentLocal = readLocalReturnsSnapshot();
      const target =
        mergeReturnsList(currentLocal).find(
          (r) => r.rmaNumber.toUpperCase() === normalized
        ) ?? null;

      if (!target) {
        return { ok: false, error: `Return ${rmaNumber} not found.` };
      }

      if (target.status !== "received" && target.status !== "inspected") {
        return {
          ok: false,
          error: `RMA must be in "received" or "inspected" status before recording inspection.`,
        };
      }

      if (input.condition === "resellable" && !input.restockWarehouseId) {
        return {
          ok: false,
          error: "Select a warehouse to restock resellable units.",
        };
      }

      const nowIso = new Date().toISOString();

      // Restock resellable items into Inventory Ledger
      if (input.condition === "resellable" && input.restockWarehouseId) {
        for (const item of target.items) {
          adjustStock({
            variantId: item.variantId,
            warehouseId: input.restockWarehouseId,
            type: "return_restock",
            quantityDelta: item.quantity,
            reason: `${target.rmaNumber} resellable return restock — ${notes}`,
            actorName: input.actorName,
          });
        }
      }

      const existingTimeline = target.timeline ?? [];
      const inspectedEvent: ReturnTimelineEvent = {
        id: `rt-${target.rmaNumber}-insp-${Date.now()}`,
        status: "inspected",
        note: `Inspection completed (${input.condition}): ${notes}`,
        actorName: input.actorName,
        createdAt: nowIso,
      };

      const outcomeEvent: ReturnTimelineEvent = {
        id: `rt-${target.rmaNumber}-out-${Date.now() + 1}`,
        status: input.outcome,
        note:
          input.outcome === "refund_pending"
            ? "Queued for simulated refund processing"
            : input.outcome === "exchanged"
              ? "Approved and marked as Exchanged"
              : `Rejected following inspection: ${notes}`,
        actorName: input.actorName,
        createdAt: nowIso,
      };

      const nextEvents =
        target.status === "received"
          ? [inspectedEvent, outcomeEvent]
          : [outcomeEvent];

      const updated: ReturnRequest = {
        ...target,
        status: input.outcome,
        inspectionCondition: input.condition,
        inspectedWarehouseId: input.restockWarehouseId,
        inspectedAt: nowIso,
        inspectedBy: input.actorName,
        resolutionNote: notes,
        refundStatus:
          input.outcome === "refund_pending"
            ? "pending"
            : input.outcome === "rejected"
              ? "cancelled"
              : target.refundStatus,
        timeline: [...existingTimeline, ...nextEvents],
        updatedAt: nowIso,
      };

      writeLocalReturnsSnapshot(upsertLocalReturn(currentLocal, updated));
      return { ok: true, returnRequest: updated };
    },
    [adjustStock, reloadInventory]
  );

  const processSimulatedRefund = React.useCallback(
    async (
      rmaNumber: string,
      input: ProcessSimulatedRefundInput
    ): Promise<ReturnMutationResult> => {
      const normalized = rmaNumber.trim().toUpperCase();

      if (IS_API_MODE) {
        try {
          const updated = await apiPost<BackendReturnShape>(
            `/v1/admin/returns/${encodeURIComponent(normalized)}/refund`,
            {
              refundStatus: input.refundStatus,
              refundAmountCents: Math.max(0, Math.round(input.amountCents)),
              note: input.note?.trim() || "",
            },
            { realm: "admin" }
          );
          const mapped = mapBackendReturn(updated);
          setApiReturns((prev) =>
            prev.map((r) =>
              r.rmaNumber.toUpperCase() === normalized ? mapped : r
            )
          );
          void reloadOrders();
          return { ok: true, returnRequest: mapped };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to record refund status."),
          };
        }
      }

      const currentLocal = readLocalReturnsSnapshot();
      const target =
        mergeReturnsList(currentLocal).find(
          (r) => r.rmaNumber.toUpperCase() === normalized
        ) ?? null;

      if (!target) {
        return { ok: false, error: `Return ${rmaNumber} not found.` };
      }

      if (target.status !== "refund_pending" && target.status !== "inspected") {
        return {
          ok: false,
          error: `RMA must be in "refund_pending" status before updating simulated refund.`,
        };
      }

      const nowIso = new Date().toISOString();
      const nextStatus: ReturnStatus =
        input.refundStatus === "processed" ? "refunded" : target.status;

      const noteText =
        input.note?.trim() ||
        `Simulated refund record marked ${input.refundStatus} ($${(input.amountCents / 100).toFixed(2)}) — no live gateway transfer`;

      const refundEvent: ReturnTimelineEvent = {
        id: `rt-${target.rmaNumber}-ref-${Date.now()}`,
        status: nextStatus,
        note: noteText,
        actorName: input.actorName,
        createdAt: nowIso,
      };

      const existingTimeline = target.timeline ?? [];
      const updated: ReturnRequest = {
        ...target,
        status: nextStatus,
        refundStatus: input.refundStatus,
        refundAmountCents: Math.max(0, Math.round(input.amountCents)),
        resolutionNote: noteText,
        timeline: [...existingTimeline, refundEvent],
        updatedAt: nowIso,
      };

      if (input.refundStatus === "processed") {
        const linkedOrder = getOrderByNumber(target.orderNumber);
        const totalOrderedUnits =
          linkedOrder?.items.reduce((sum, i) => sum + i.quantity, 0) ?? 0;
        const returnedUnits = target.items.reduce(
          (sum, i) => sum + i.quantity,
          0
        );
        const allItemsReturned =
          totalOrderedUnits > 0 && returnedUnits >= totalOrderedUnits;

        syncOrderReturnSettlement(target.orderNumber, {
          refundAmountCents: updated.refundAmountCents,
          allItemsReturned,
          actorName: input.actorName,
          rmaNumber: target.rmaNumber,
        });
      }

      writeLocalReturnsSnapshot(upsertLocalReturn(currentLocal, updated));
      return { ok: true, returnRequest: updated };
    },
    [getOrderByNumber, reloadOrders, syncOrderReturnSettlement]
  );

  const value = React.useMemo<ReturnsContextValue>(
    () => ({
      returns,
      getCustomerReturns,
      getReturnByNumber,
      getEligibleOrdersForReturn,
      createReturnRequest,
      transitionReturnStatus,
      recordReturnInspection,
      processSimulatedRefund,
      reloadReturns,
    }),
    [
      returns,
      getCustomerReturns,
      getReturnByNumber,
      getEligibleOrdersForReturn,
      createReturnRequest,
      transitionReturnStatus,
      recordReturnInspection,
      processSimulatedRefund,
      reloadReturns,
    ]
  );

  return (
    <ReturnsContext.Provider value={value}>{children}</ReturnsContext.Provider>
  );
}

export function useReturns(): ReturnsContextValue {
  const ctx = React.useContext(ReturnsContext);
  if (!ctx) {
    throw new Error("useReturns must be used within a ReturnsProvider");
  }
  const isHydrated = useIsHydrated();

  return React.useMemo<ReturnsContextValue>(() => {
    if (isHydrated) {
      return ctx;
    }
    if (IS_API_MODE) {
      return {
        ...ctx,
        returns: [],
        getCustomerReturns: () => [],
        getReturnByNumber: () => null,
        getEligibleOrdersForReturn: () => [],
      };
    }
    return {
      ...ctx,
      returns: SEEDED_RETURNS_SORTED,
      getCustomerReturns: (customerId: string, customerEmail?: string) => {
        const normalizedEmail = customerEmail?.trim().toLowerCase();
        return SEEDED_RETURNS_SORTED.filter(
          (rma) =>
            rma.customerId === customerId ||
            (normalizedEmail &&
              rma.customerEmail?.toLowerCase() === normalizedEmail)
        );
      },
      getReturnByNumber: (rmaNumber: string) => {
        const normalized = rmaNumber.trim().toUpperCase();
        if (!normalized) return null;
        return (
          SEEDED_RETURNS_SORTED.find(
            (r) => r.rmaNumber.toUpperCase() === normalized
          ) ?? null
        );
      },
      getEligibleOrdersForReturn: (customerOrders: Order[]) =>
        computeEligibleOrders(customerOrders, SEEDED_RETURNS_SORTED),
    };
  }, [ctx, isHydrated]);
}
