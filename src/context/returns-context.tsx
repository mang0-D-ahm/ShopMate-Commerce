"use client";

import * as React from "react";
import { RETURN_REQUESTS } from "@/data/mock-db";
import { useIsHydrated } from "@/hooks/use-hydrated";
import type {
  Order,
  OrderItem,
  ReturnItem,
  ReturnRequest,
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

export type CreateReturnRequestResult =
  | { ok: true; returnRequest: ReturnRequest }
  | { ok: false; error: string };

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
  ) => CreateReturnRequestResult;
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
  const localReturns = React.useSyncExternalStore(
    subscribeToReturns,
    readLocalReturnsSnapshot,
    getServerReturnsSnapshot
  );

  const returns = React.useMemo<ReturnRequest[]>(() => {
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
  }, [localReturns]);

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
    (input: CreateReturnRequestInput): CreateReturnRequestResult => {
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

      const currentLocal = readLocalReturnsSnapshot();
      const mergedMap = new Map<string, ReturnRequest>();
      for (const seeded of RETURN_REQUESTS) {
        mergedMap.set(seeded.rmaNumber.toUpperCase(), seeded);
      }
      for (const local of currentLocal) {
        mergedMap.set(local.rmaNumber.toUpperCase(), local);
      }
      const allExisting = Array.from(mergedMap.values());

      const remainingMap = new Map(
        computeRemainingReturnableItems(input.order, allExisting).map((entry) => [
          entry.orderItem.id,
          entry.remainingQuantity,
        ])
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

  const value = React.useMemo<ReturnsContextValue>(
    () => ({
      returns,
      getCustomerReturns,
      getReturnByNumber,
      getEligibleOrdersForReturn,
      createReturnRequest,
    }),
    [
      returns,
      getCustomerReturns,
      getReturnByNumber,
      getEligibleOrdersForReturn,
      createReturnRequest,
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
