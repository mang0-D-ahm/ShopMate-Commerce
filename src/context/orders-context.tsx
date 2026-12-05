"use client";

import * as React from "react";
import { getVariantAvailableStock } from "@/context/cart-context";
import { ORDERS, SHIPMENTS, SHIPPING_METHODS } from "@/data/mock-db";
import { useIsHydrated } from "@/hooks/use-hydrated";
import { canCustomerCancelOrder } from "@/lib/commerce-rules";
import type {
  CartItem,
  Order,
  OrderItem,
  OrderStatus,
  OrderStatusHistoryEntry,
  PaymentStatus,
  Shipment,
  ShippingAddressSnapshot,
} from "@/types/commerce";

const ORDERS_STORAGE_KEY = "shopmate_orders_v1";
const EMPTY_LOCAL_ORDERS: StoredLocalOrder[] = [];
const SEEDED_ORDERS_SORTED: Order[] = [...ORDERS].sort((a, b) =>
  b.createdAt.localeCompare(a.createdAt)
);

export type SimulatedPaymentMode = "auto_paid" | "manual" | "random";

interface StoredLocalOrder extends Order {
  idempotencyKey?: string;
}

type Listener = () => void;
const listeners = new Set<Listener>();

let cachedRaw: string | null = null;
let cachedLocalOrders: StoredLocalOrder[] = EMPTY_LOCAL_ORDERS;

function emitOrdersChange() {
  for (const listener of listeners) {
    listener();
  }
}

function readLocalOrdersSnapshot(): StoredLocalOrder[] {
  if (typeof window === "undefined") {
    return EMPTY_LOCAL_ORDERS;
  }
  try {
    const raw = window.localStorage.getItem(ORDERS_STORAGE_KEY);
    if (raw === cachedRaw) {
      return cachedLocalOrders;
    }
    if (!raw) {
      cachedRaw = raw;
      cachedLocalOrders = EMPTY_LOCAL_ORDERS;
      return cachedLocalOrders;
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      cachedRaw = raw;
      cachedLocalOrders = EMPTY_LOCAL_ORDERS;
      return cachedLocalOrders;
    }
    const valid = parsed.filter(
      (entry): entry is StoredLocalOrder =>
        Boolean(entry) &&
        typeof entry === "object" &&
        typeof (entry as StoredLocalOrder).id === "string" &&
        typeof (entry as StoredLocalOrder).orderNumber === "string"
    );
    cachedRaw = raw;
    cachedLocalOrders = valid;
    return cachedLocalOrders;
  } catch {
    cachedRaw = null;
    cachedLocalOrders = EMPTY_LOCAL_ORDERS;
    return EMPTY_LOCAL_ORDERS;
  }
}

function writeLocalOrdersSnapshot(nextOrders: StoredLocalOrder[]) {
  if (typeof window === "undefined") {
    return;
  }
  try {
    const serialized = JSON.stringify(nextOrders);
    cachedRaw = serialized;
    cachedLocalOrders = nextOrders;
    window.localStorage.setItem(ORDERS_STORAGE_KEY, serialized);
    emitOrdersChange();
  } catch {
    // Ignore storage quota errors cleanly
  }
}

function subscribeToOrders(listener: Listener): () => void {
  listeners.add(listener);
  if (typeof window === "undefined") {
    return () => {
      listeners.delete(listener);
    };
  }
  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === ORDERS_STORAGE_KEY) {
      listener();
    }
  };
  window.addEventListener("storage", handleStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", handleStorage);
  };
}

function getServerOrdersSnapshot(): StoredLocalOrder[] {
  return EMPTY_LOCAL_ORDERS;
}

export interface PlaceOrderInput {
  idempotencyKey: string;
  customerId?: string;
  customerEmail: string;
  customerName: string;
  shippingAddress: ShippingAddressSnapshot;
  shippingMethodId: string;
  items: CartItem[];
  paymentMode: SimulatedPaymentMode;
  notes?: string;
}

export type PlaceOrderResult =
  | { ok: true; order: Order; deduplicated: boolean }
  | { ok: false; error: string };

export interface TrackedOrderResult {
  order: Order;
  shipments: Shipment[];
}

export type CancelOrderResult =
  | { ok: true; order: Order }
  | { ok: false; error: string };

export interface OrdersContextValue {
  orders: Order[];
  placeOrder: (input: PlaceOrderInput) => PlaceOrderResult;
  cancelOrder: (
    orderNumber: string,
    reason: string,
    actorName?: string
  ) => CancelOrderResult;
  getOrderByNumber: (orderNumber: string) => Order | null;
  getCustomerOrders: (customerEmail: string) => Order[];
  trackOrder: (orderNumber: string, email: string) => TrackedOrderResult | null;
  getShipmentsForOrder: (orderId: string) => Shipment[];
}

const OrdersContext = React.createContext<OrdersContextValue | null>(null);

const RANDOM_QA_OUTCOMES: {
  paymentStatus: PaymentStatus;
  status: OrderStatus;
  note: string;
}[] = [
  {
    paymentStatus: "paid",
    status: "confirmed",
    note: "Simulated QA payment settled (Paid)",
  },
  {
    paymentStatus: "pending",
    status: "pending",
    note: "Simulated QA payment pending verification",
  },
  {
    paymentStatus: "authorized",
    status: "confirmed",
    note: "Simulated QA payment authorized — ready for capture",
  },
  {
    paymentStatus: "failed",
    status: "on_hold",
    note: "Simulated QA payment declined — placed on hold",
  },
];

function resolveSimulatedOutcome(
  mode: SimulatedPaymentMode,
  localCount: number
): { paymentStatus: PaymentStatus; status: OrderStatus; note: string } {
  if (mode === "auto_paid") {
    return {
      paymentStatus: "paid",
      status: "confirmed",
      note: "Simulated payment marked Paid (No-Gateway v1 mode)",
    };
  }
  if (mode === "manual") {
    return {
      paymentStatus: "unpaid",
      status: "pending",
      note: "Order submitted in Manual Unpaid mode",
    };
  }
  return RANDOM_QA_OUTCOMES[localCount % RANDOM_QA_OUTCOMES.length];
}

function generateNextOrderNumber(existingOrders: Order[]): string {
  const existingNumbers = new Set(
    existingOrders.map((o) => o.orderNumber.toUpperCase())
  );
  let seq = 100255;
  while (existingNumbers.has(`SM-${seq}`)) {
    seq += 1;
  }
  return `SM-${seq}`;
}

export function OrdersProvider({ children }: { children: React.ReactNode }) {
  const localOrders = React.useSyncExternalStore(
    subscribeToOrders,
    readLocalOrdersSnapshot,
    getServerOrdersSnapshot
  );

  const orders = React.useMemo<Order[]>(() => {
    const byNumber = new Map<string, Order>();
    for (const seeded of ORDERS) {
      byNumber.set(seeded.orderNumber.toUpperCase(), seeded);
    }
    // Local orders and local overrides take precedence over seeded rows
    for (const local of localOrders) {
      byNumber.set(local.orderNumber.toUpperCase(), local);
    }
    return Array.from(byNumber.values()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
  }, [localOrders]);

  const placeOrder = React.useCallback(
    (input: PlaceOrderInput): PlaceOrderResult => {
      if (input.items.length === 0) {
        return {
          ok: false,
          error: "Your cart is empty. Add items before placing an order.",
        };
      }

      const currentLocal = readLocalOrdersSnapshot();
      const existingByIdempotency = currentLocal.find(
        (order) =>
          order.idempotencyKey &&
          order.idempotencyKey === input.idempotencyKey
      );
      if (existingByIdempotency) {
        return {
          ok: true,
          order: existingByIdempotency,
          deduplicated: true,
        };
      }

      // Validate live stock for all items
      for (const item of input.items) {
        const available = getVariantAvailableStock(item.variantId);
        if (available < item.quantity) {
          return {
            ok: false,
            error:
              available <= 0
                ? `${item.productName} (${item.variantTitle}) is out of stock.`
                : `Only ${available} units of ${item.productName} (${item.variantTitle}) remain in stock.`,
          };
        }
      }

      const shippingMethod =
        SHIPPING_METHODS.find((m) => m.id === input.shippingMethodId) ??
        SHIPPING_METHODS[0];

      const allExisting: Order[] = [...currentLocal, ...ORDERS];
      const orderNumber = generateNextOrderNumber(allExisting);
      const orderId = `ord-${orderNumber.toLowerCase()}`;
      const nowIso = new Date().toISOString();

      const orderItems: OrderItem[] = input.items.map((cartItem, idx) => ({
        id: `oi-${orderNumber}-${idx + 1}`,
        orderId,
        productId: cartItem.productId,
        variantId: cartItem.variantId,
        sku: cartItem.sku,
        productName: cartItem.productName,
        variantTitle: cartItem.variantTitle,
        imageUrl: cartItem.imageUrl,
        unitPriceCents: cartItem.unitPriceCents,
        quantity: cartItem.quantity,
        totalCents: cartItem.unitPriceCents * cartItem.quantity,
        fulfilledQuantity: 0,
      }));

      const subtotalCents = orderItems.reduce(
        (sum, item) => sum + item.totalCents,
        0
      );
      const shippingCents = shippingMethod?.priceCents ?? 0;
      const taxCents = 0;
      const discountCents = 0;
      const totalCents = subtotalCents + shippingCents + taxCents - discountCents;

      const outcome = resolveSimulatedOutcome(
        input.paymentMode,
        currentLocal.length
      );

      const newOrder: StoredLocalOrder = {
        id: orderId,
        idempotencyKey: input.idempotencyKey,
        orderNumber,
        customerId: input.customerId ?? "guest",
        customerEmail: input.customerEmail.trim(),
        customerName: input.customerName.trim(),
        status: outcome.status,
        paymentStatus: outcome.paymentStatus,
        fulfillmentStatus: "unfulfilled",
        shippingAddressSnapshot: input.shippingAddress,
        shippingMethodId: shippingMethod.id,
        shippingMethodName: shippingMethod.name,
        items: orderItems,
        statusHistory: [
          {
            id: `sh-${orderNumber}-1`,
            status: "pending",
            note: "Order submitted via ShopMate Checkout",
            actorName: input.customerName.trim(),
            createdAt: nowIso,
          },
          ...(outcome.status !== "pending"
            ? [
                {
                  id: `sh-${orderNumber}-2`,
                  status: outcome.status,
                  note: outcome.note,
                  actorName: "System (Simulated Gateway)",
                  createdAt: nowIso,
                },
              ]
            : []),
        ],
        subtotalCents,
        shippingCents,
        taxCents,
        discountCents,
        totalCents,
        notes: input.notes,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      writeLocalOrdersSnapshot([newOrder, ...currentLocal]);
      return { ok: true, order: newOrder, deduplicated: false };
    },
    []
  );

  const cancelOrder = React.useCallback(
    (
      orderNumber: string,
      reason: string,
      actorName?: string
    ): CancelOrderResult => {
      const normalized = orderNumber.trim().toUpperCase();
      if (!normalized) {
        return { ok: false, error: "Order number is required." };
      }

      const currentLocal = readLocalOrdersSnapshot();
      const target =
        currentLocal.find(
          (o) => o.orderNumber.toUpperCase() === normalized
        ) ??
        ORDERS.find((o) => o.orderNumber.toUpperCase() === normalized) ??
        null;

      if (!target) {
        return { ok: false, error: `Order ${orderNumber} was not found.` };
      }

      if (!canCustomerCancelOrder(target.status)) {
        return {
          ok: false,
          error: `Orders in "${target.status}" status can no longer be self-cancelled. Please contact support.`,
        };
      }

      const cleanReason = reason.trim() || "Cancelled by customer";
      const nowIso = new Date().toISOString();
      const fromStatus = target.status;
      const nextPaymentStatus: PaymentStatus =
        target.paymentStatus === "unpaid" ||
        target.paymentStatus === "authorized" ||
        target.paymentStatus === "pending"
          ? "voided"
          : target.paymentStatus;

      const historyEntry: OrderStatusHistoryEntry = {
        id: `sh-${target.orderNumber}-${target.statusHistory.length + 1}`,
        status: "cancelled",
        fromStatus,
        toStatus: "cancelled",
        reason: cleanReason,
        note: `Order cancelled (${cleanReason})${
          nextPaymentStatus === "voided" ? " · Authorization voided" : ""
        }`,
        actorName: actorName?.trim() || target.customerName,
        createdAt: nowIso,
      };

      const updatedOrder: StoredLocalOrder = {
        ...target,
        status: "cancelled",
        paymentStatus: nextPaymentStatus,
        cancelledAt: nowIso,
        cancellationReason: cleanReason,
        updatedAt: nowIso,
        statusHistory: [...target.statusHistory, historyEntry],
      };

      const existsInLocal = currentLocal.some(
        (o) => o.orderNumber.toUpperCase() === normalized
      );
      const nextLocal = existsInLocal
        ? currentLocal.map((o) =>
            o.orderNumber.toUpperCase() === normalized ? updatedOrder : o
          )
        : [updatedOrder, ...currentLocal];

      writeLocalOrdersSnapshot(nextLocal);
      return { ok: true, order: updatedOrder };
    },
    []
  );

  const getOrderByNumber = React.useCallback(
    (orderNumber: string): Order | null => {
      const normalized = orderNumber.trim().toUpperCase();
      if (!normalized) return null;
      return (
        orders.find(
          (order) => order.orderNumber.toUpperCase() === normalized
        ) ?? null
      );
    },
    [orders]
  );

  const getCustomerOrders = React.useCallback(
    (customerEmail: string): Order[] => {
      const normalized = customerEmail.trim().toLowerCase();
      if (!normalized) return [];
      return orders.filter(
        (order) => order.customerEmail.toLowerCase() === normalized
      );
    },
    [orders]
  );

  const getShipmentsForOrder = React.useCallback((orderId: string): Shipment[] => {
    return SHIPMENTS.filter((shipment) => shipment.orderId === orderId);
  }, []);

  const trackOrder = React.useCallback(
    (orderNumber: string, email: string): TrackedOrderResult | null => {
      const normalizedOrder = orderNumber.trim().toUpperCase();
      const normalizedEmail = email.trim().toLowerCase();
      if (!normalizedOrder || !normalizedEmail) return null;

      const matched = orders.find(
        (order) =>
          order.orderNumber.toUpperCase() === normalizedOrder &&
          order.customerEmail.toLowerCase() === normalizedEmail
      );
      if (!matched) return null;

      return {
        order: matched,
        shipments: SHIPMENTS.filter((s) => s.orderId === matched.id),
      };
    },
    [orders]
  );

  const value = React.useMemo<OrdersContextValue>(
    () => ({
      orders,
      placeOrder,
      cancelOrder,
      getOrderByNumber,
      getCustomerOrders,
      trackOrder,
      getShipmentsForOrder,
    }),
    [
      orders,
      placeOrder,
      cancelOrder,
      getOrderByNumber,
      getCustomerOrders,
      trackOrder,
      getShipmentsForOrder,
    ]
  );

  return (
    <OrdersContext.Provider value={value}>{children}</OrdersContext.Provider>
  );
}

export function useOrders(): OrdersContextValue {
  const ctx = React.useContext(OrdersContext);
  if (!ctx) {
    throw new Error("useOrders must be used within an OrdersProvider");
  }
  const isHydrated = useIsHydrated();

  return React.useMemo<OrdersContextValue>(() => {
    if (isHydrated) {
      return ctx;
    }
    return {
      ...ctx,
      orders: SEEDED_ORDERS_SORTED,
      getOrderByNumber: (orderNumber: string) => {
        const normalized = orderNumber.trim().toUpperCase();
        if (!normalized) return null;
        return (
          SEEDED_ORDERS_SORTED.find(
            (order) => order.orderNumber.toUpperCase() === normalized
          ) ?? null
        );
      },
      getCustomerOrders: (customerEmail: string) => {
        const normalized = customerEmail.trim().toLowerCase();
        if (!normalized) return [];
        return SEEDED_ORDERS_SORTED.filter(
          (order) => order.customerEmail.toLowerCase() === normalized
        );
      },
      trackOrder: (orderNumber: string, email: string) => {
        const normalizedOrder = orderNumber.trim().toUpperCase();
        const normalizedEmail = email.trim().toLowerCase();
        if (!normalizedOrder || !normalizedEmail) return null;

        const matched = SEEDED_ORDERS_SORTED.find(
          (order) =>
            order.orderNumber.toUpperCase() === normalizedOrder &&
            order.customerEmail.toLowerCase() === normalizedEmail
        );
        if (!matched) return null;

        return {
          order: matched,
          shipments: SHIPMENTS.filter((s) => s.orderId === matched.id),
        };
      },
    };
  }, [ctx, isHydrated]);
}
