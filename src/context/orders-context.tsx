"use client";

import * as React from "react";
import { getVariantAvailableStock } from "@/context/cart-context";
import { useInventory } from "@/context/inventory-context";
import { ORDERS, SHIPMENTS, SHIPPING_METHODS, WAREHOUSES } from "@/data/mock-db";
import { useIsHydrated } from "@/hooks/use-hydrated";
import {
  apiGet,
  apiPatch,
  apiPost,
  getErrorMessage,
  IS_API_MODE,
} from "@/lib/api-client";
import {
  canCustomerCancelOrder,
  canTransitionOrderStatus,
} from "@/lib/commerce-rules";
import { generateTrackingNumber } from "@/lib/simulated-carrier";
import type {
  CarrierCode,
  CartItem,
  Order,
  OrderInternalNote,
  OrderItem,
  OrderStatus,
  OrderStatusHistoryEntry,
  PaymentStatus,
  Shipment,
  ShipmentItem,
  ShipmentStatus,
  ShippingAddressSnapshot,
  TrackingEvent,
} from "@/types/commerce";

const ORDERS_STORAGE_KEY = "shopmate_orders_v1";

interface StoredLocalOrder extends Order {
  idempotencyKey?: string;
}

interface StoredOrdersAndShipments {
  orders: StoredLocalOrder[];
  shipments: Shipment[];
}

const EMPTY_LOCAL_STATE: StoredOrdersAndShipments = {
  orders: [],
  shipments: [],
};

const SEEDED_ORDERS_SORTED: Order[] = [...ORDERS].sort((a, b) =>
  b.createdAt.localeCompare(a.createdAt)
);

const SEEDED_SHIPMENTS_SORTED: Shipment[] = [...SHIPMENTS].sort((a, b) =>
  b.createdAt.localeCompare(a.createdAt)
);

export type SimulatedPaymentMode = "auto_paid" | "manual" | "random";

type Listener = () => void;
const listeners = new Set<Listener>();

let cachedRaw: string | null = null;
let cachedState: StoredOrdersAndShipments = EMPTY_LOCAL_STATE;

function emitOrdersChange() {
  for (const listener of listeners) {
    listener();
  }
}

function isValidOrderEntry(entry: unknown): entry is StoredLocalOrder {
  return (
    Boolean(entry) &&
    typeof entry === "object" &&
    typeof (entry as StoredLocalOrder).id === "string" &&
    typeof (entry as StoredLocalOrder).orderNumber === "string"
  );
}

function isValidShipmentEntry(entry: unknown): entry is Shipment {
  return (
    Boolean(entry) &&
    typeof entry === "object" &&
    typeof (entry as Shipment).id === "string" &&
    typeof (entry as Shipment).orderId === "string" &&
    typeof (entry as Shipment).trackingNumber === "string"
  );
}

function readLocalOrdersStateSnapshot(): StoredOrdersAndShipments {
  if (typeof window === "undefined") {
    return EMPTY_LOCAL_STATE;
  }
  try {
    const raw = window.localStorage.getItem(ORDERS_STORAGE_KEY);
    if (raw === cachedRaw) {
      return cachedState;
    }
    if (!raw) {
      cachedRaw = raw;
      cachedState = EMPTY_LOCAL_STATE;
      return cachedState;
    }
    const parsed: unknown = JSON.parse(raw);

    // Backward compatible with legacy StoredLocalOrder[] array format
    if (Array.isArray(parsed)) {
      const validOrders = parsed.filter(isValidOrderEntry);
      cachedRaw = raw;
      cachedState = { orders: validOrders, shipments: [] };
      return cachedState;
    }

    if (parsed && typeof parsed === "object") {
      const obj = parsed as Partial<StoredOrdersAndShipments>;
      const validOrders = Array.isArray(obj.orders)
        ? obj.orders.filter(isValidOrderEntry)
        : [];
      const validShipments = Array.isArray(obj.shipments)
        ? obj.shipments.filter(isValidShipmentEntry)
        : [];
      cachedRaw = raw;
      cachedState = { orders: validOrders, shipments: validShipments };
      return cachedState;
    }

    cachedRaw = raw;
    cachedState = EMPTY_LOCAL_STATE;
    return cachedState;
  } catch {
    cachedRaw = null;
    cachedState = EMPTY_LOCAL_STATE;
    return EMPTY_LOCAL_STATE;
  }
}

function writeLocalOrdersStateSnapshot(nextState: StoredOrdersAndShipments) {
  if (typeof window === "undefined") {
    return;
  }
  try {
    const serialized = JSON.stringify(nextState);
    cachedRaw = serialized;
    cachedState = nextState;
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

function getServerOrdersSnapshot(): StoredOrdersAndShipments {
  return EMPTY_LOCAL_STATE;
}

function mergeOrdersList(localOrders: StoredLocalOrder[]): Order[] {
  const byNumber = new Map<string, Order>();
  for (const seeded of ORDERS) {
    byNumber.set(seeded.orderNumber.toUpperCase(), seeded);
  }
  for (const local of localOrders) {
    byNumber.set(local.orderNumber.toUpperCase(), local);
  }
  return Array.from(byNumber.values()).sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt)
  );
}

function mergeShipmentsList(localShipments: Shipment[]): Shipment[] {
  const byId = new Map<string, Shipment>();
  for (const seeded of SHIPMENTS) {
    byId.set(seeded.id, seeded);
  }
  for (const local of localShipments) {
    byId.set(local.id, local);
  }
  return Array.from(byId.values()).sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt)
  );
}

function upsertLocalOrder(
  currentLocal: StoredLocalOrder[],
  updatedOrder: StoredLocalOrder
): StoredLocalOrder[] {
  const normalized = updatedOrder.orderNumber.toUpperCase();
  const exists = currentLocal.some(
    (o) => o.orderNumber.toUpperCase() === normalized
  );
  return exists
    ? currentLocal.map((o) =>
        o.orderNumber.toUpperCase() === normalized ? updatedOrder : o
      )
    : [updatedOrder, ...currentLocal];
}

function upsertLocalShipment(
  currentLocal: Shipment[],
  updatedShipment: Shipment
): Shipment[] {
  const exists = currentLocal.some((s) => s.id === updatedShipment.id);
  return exists
    ? currentLocal.map((s) =>
        s.id === updatedShipment.id ? updatedShipment : s
      )
    : [updatedShipment, ...currentLocal];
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

export type OrderMutationResult =
  | { ok: true; order: Order }
  | { ok: false; error: string };

export type ShipmentMutationResult =
  | { ok: true; shipment: Shipment; order: Order }
  | { ok: false; error: string };

export interface CreateShipmentInput {
  carrier: CarrierCode;
  items: { variantId: string; quantity: number }[];
  warehouseId: string;
  trackingNumber?: string;
  actorName: string;
}

export interface AddTrackingEventInput {
  status: ShipmentStatus;
  location: string;
  description: string;
  actorName: string;
}

export interface SyncOrderReturnInput {
  refundAmountCents: number;
  allItemsReturned: boolean;
  actorName: string;
  rmaNumber: string;
}

export interface OrdersContextValue {
  orders: Order[];
  shipments: Shipment[];
  placeOrder: (input: PlaceOrderInput) => Promise<PlaceOrderResult>;
  cancelOrder: (
    orderNumber: string,
    reason: string,
    actorName?: string
  ) => Promise<OrderMutationResult>;
  getOrderByNumber: (orderNumber: string) => Order | null;
  getCustomerOrders: (customerEmail: string) => Order[];
  trackOrder: (orderNumber: string, email: string) => TrackedOrderResult | null;
  getShipmentsForOrder: (orderId: string) => Shipment[];
  transitionOrderStatus: (
    orderNumber: string,
    nextStatus: OrderStatus,
    meta: { actorName: string; actorId?: string; reason?: string }
  ) => Promise<OrderMutationResult>;
  updateSimulatedPaymentStatus: (
    orderNumber: string,
    nextPaymentStatus: PaymentStatus,
    meta: { actorName: string; reason?: string }
  ) => Promise<OrderMutationResult>;
  addOrderNote: (
    orderNumber: string,
    note: { actorName: string; body: string }
  ) => Promise<OrderMutationResult>;
  createShipment: (
    orderNumber: string,
    input: CreateShipmentInput
  ) => Promise<ShipmentMutationResult>;
  addShipmentTrackingEvent: (
    orderNumber: string,
    shipmentId: string,
    input: AddTrackingEventInput
  ) => Promise<ShipmentMutationResult>;
  syncOrderReturnSettlement: (
    orderNumber: string,
    input: SyncOrderReturnInput
  ) => OrderMutationResult;
  reloadOrders: () => Promise<void>;
}

const API_GUEST_ORDERS_KEY = "shopmate_api_guest_orders_v1";

function readApiGuestOrders(): Order[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.sessionStorage.getItem(API_GUEST_ORDERS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isValidOrderEntry) : [];
  } catch {
    return [];
  }
}

function saveApiGuestOrder(order: Order) {
  if (typeof window === "undefined") return;
  try {
    const prev = readApiGuestOrders().filter(
      (o) => o.orderNumber.toUpperCase() !== order.orderNumber.toUpperCase()
    );
    window.sessionStorage.setItem(
      API_GUEST_ORDERS_KEY,
      JSON.stringify([order, ...prev].slice(0, 15))
    );
  } catch {
    // Ignore storage errors cleanly
  }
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
  const { recordOrderInventoryTransition, reloadInventory } = useInventory();
  const localState = React.useSyncExternalStore(
    subscribeToOrders,
    readLocalOrdersStateSnapshot,
    getServerOrdersSnapshot
  );

  const [apiOrders, setApiOrders] = React.useState<Order[]>([]);
  const [apiShipments, setApiShipments] = React.useState<Shipment[]>([]);

  const reloadOrders = React.useCallback(async () => {
    if (!IS_API_MODE) return;
    const isAdminRoute =
      typeof window !== "undefined" &&
      window.location.pathname.startsWith("/admin");

    if (isAdminRoute) {
      try {
        const [ordersRes, shipmentsRes] = await Promise.all([
          apiGet<Order[]>("/v1/admin/orders", { realm: "admin" }),
          apiGet<Shipment[]>("/v1/admin/shipments", { realm: "admin" }),
        ]);
        setApiOrders(
          [...ordersRes].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        );
        setApiShipments(
          [...shipmentsRes].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        );
      } catch {
        // Admin login screen or unauthorized role keeps clean state
      }
      return;
    }

    const guestCached = readApiGuestOrders();
    try {
      const summaries = await apiGet<Array<{ orderNumber: string }>>(
        "/v1/account/orders",
        { realm: "customer" }
      );
      const details = await Promise.all(
        summaries.slice(0, 30).map((s) =>
          apiGet<Order & { shipments?: Shipment[] }>(
            `/v1/account/orders/${encodeURIComponent(s.orderNumber)}`,
            { realm: "customer" }
          )
        )
      );
      const mergedMap = new Map<string, Order>();
      for (const o of [...details, ...guestCached]) {
        const key = o.orderNumber.toUpperCase();
        if (!mergedMap.has(key)) mergedMap.set(key, o);
      }
      const nextOrders = Array.from(mergedMap.values()).sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt)
      );
      const nextShipments = nextOrders
        .flatMap((o) => ((o as Order & { shipments?: Shipment[] }).shipments ?? []))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      setApiOrders(nextOrders);
      setApiShipments(nextShipments);
    } catch {
      if (guestCached.length > 0) {
        setApiOrders(guestCached);
        setApiShipments(
          guestCached.flatMap(
            (o) => (o as Order & { shipments?: Shipment[] }).shipments ?? []
          )
        );
      } else {
        setApiOrders([]);
        setApiShipments([]);
      }
    }
  }, []);

  React.useEffect(() => {
    if (!IS_API_MODE) return;
    const timer = window.setTimeout(() => {
      void reloadOrders();
    }, 0);
    const handleAuthChanged = () => {
      void reloadOrders();
    };
    window.addEventListener("shopmate:auth-changed", handleAuthChanged);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("shopmate:auth-changed", handleAuthChanged);
    };
  }, [reloadOrders]);

  const orders = React.useMemo<Order[]>(
    () => (IS_API_MODE ? apiOrders : mergeOrdersList(localState.orders)),
    [apiOrders, localState.orders]
  );

  const shipments = React.useMemo<Shipment[]>(
    () => (IS_API_MODE ? apiShipments : mergeShipmentsList(localState.shipments)),
    [apiShipments, localState.shipments]
  );

  const placeOrder = React.useCallback(
    async (input: PlaceOrderInput): Promise<PlaceOrderResult> => {
      if (input.items.length === 0) {
        return {
          ok: false,
          error: "Your cart is empty. Add items before placing an order.",
        };
      }

      if (IS_API_MODE) {
        try {
          const placed = await apiPost<Order & { shipments?: Shipment[] }>(
            "/v1/store/checkout",
            {
              idempotencyKey: input.idempotencyKey,
              email: input.customerEmail.trim().toLowerCase(),
              shippingAddress: {
                fullName: input.shippingAddress.fullName.trim(),
                line1: input.shippingAddress.line1.trim(),
                line2: input.shippingAddress.line2?.trim() || null,
                city: input.shippingAddress.city.trim(),
                state: input.shippingAddress.state.trim().toUpperCase(),
                postalCode: input.shippingAddress.postalCode.trim(),
                country: "US",
                phone: input.shippingAddress.phone.trim(),
              },
              shippingMethodId: input.shippingMethodId,
              notes: input.notes?.trim() || null,
              paymentModeOverride: input.paymentMode,
            },
            { realm: "customer" }
          );
          saveApiGuestOrder(placed);
          setApiOrders((prev) => [
            placed,
            ...prev.filter(
              (o) =>
                o.orderNumber.toUpperCase() !== placed.orderNumber.toUpperCase()
            ),
          ]);
          void reloadInventory();
          return { ok: true, order: placed, deduplicated: false };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to complete checkout."),
          };
        }
      }

      const currentState = readLocalOrdersStateSnapshot();
      const existingByIdempotency = currentState.orders.find(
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

      const allExisting = mergeOrdersList(currentState.orders);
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
        currentState.orders.length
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

      writeLocalOrdersStateSnapshot({
        ...currentState,
        orders: [newOrder, ...currentState.orders],
      });
      return { ok: true, order: newOrder, deduplicated: false };
    },
    [reloadInventory]
  );

  const cancelOrder = React.useCallback(
    async (
      orderNumber: string,
      reason: string,
      actorName?: string
    ): Promise<OrderMutationResult> => {
      const normalized = orderNumber.trim().toUpperCase();
      if (!normalized) {
        return { ok: false, error: "Order number is required." };
      }

      if (IS_API_MODE) {
        try {
          const updated = await apiPost<Order & { shipments?: Shipment[] }>(
            `/v1/account/orders/${encodeURIComponent(normalized)}/cancel`,
            { reason: reason.trim() || "Cancelled by customer before fulfillment" },
            { realm: "customer" }
          );
          setApiOrders((prev) =>
            prev.map((o) =>
              o.orderNumber.toUpperCase() === normalized ? updated : o
            )
          );
          void reloadInventory();
          return { ok: true, order: updated };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to cancel order."),
          };
        }
      }

      const currentState = readLocalOrdersStateSnapshot();
      const target =
        mergeOrdersList(currentState.orders).find(
          (o) => o.orderNumber.toUpperCase() === normalized
        ) ?? null;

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

      recordOrderInventoryTransition({
        action: "release",
        orderNumber: target.orderNumber,
        items: target.items.map((i) => ({
          variantId: i.variantId,
          quantity: i.quantity,
        })),
        actorName: actorName?.trim() || target.customerName,
      });

      writeLocalOrdersStateSnapshot({
        ...currentState,
        orders: upsertLocalOrder(currentState.orders, updatedOrder),
      });
      return { ok: true, order: updatedOrder };
    },
    [recordOrderInventoryTransition, reloadInventory]
  );

  const transitionOrderStatus = React.useCallback(
    async (
      orderNumber: string,
      nextStatus: OrderStatus,
      meta: { actorName: string; actorId?: string; reason?: string }
    ): Promise<OrderMutationResult> => {
      const normalized = orderNumber.trim().toUpperCase();

      if (IS_API_MODE) {
        try {
          const updated = await apiPost<Order>(
            `/v1/admin/orders/${encodeURIComponent(normalized)}/transition`,
            {
              status: nextStatus,
              reason: meta.reason?.trim() || null,
            },
            { realm: "admin" }
          );
          setApiOrders((prev) =>
            prev.map((o) =>
              o.orderNumber.toUpperCase() === normalized ? updated : o
            )
          );
          void reloadInventory();
          return { ok: true, order: updated };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to transition order status."),
          };
        }
      }
      const currentState = readLocalOrdersStateSnapshot();
      const target =
        mergeOrdersList(currentState.orders).find(
          (o) => o.orderNumber.toUpperCase() === normalized
        ) ?? null;

      if (!target) {
        return { ok: false, error: `Order ${orderNumber} not found.` };
      }

      if (!canTransitionOrderStatus(target.status, nextStatus)) {
        return {
          ok: false,
          error: `Illegal status transition from "${target.status}" to "${nextStatus}".`,
        };
      }

      const nowIso = new Date().toISOString();
      const fromStatus = target.status;
      const reasonText = meta.reason?.trim();

      let nextPaymentStatus = target.paymentStatus;
      if (
        nextStatus === "cancelled" &&
        (target.paymentStatus === "unpaid" ||
          target.paymentStatus === "authorized" ||
          target.paymentStatus === "pending")
      ) {
        nextPaymentStatus = "voided";
      }

      if (nextStatus === "processing") {
        recordOrderInventoryTransition({
          action: "commit",
          orderNumber: target.orderNumber,
          items: target.items.map((i) => ({
            variantId: i.variantId,
            quantity: i.quantity,
          })),
          actorName: meta.actorName,
          actorId: meta.actorId,
        });
      } else if (nextStatus === "cancelled") {
        recordOrderInventoryTransition({
          action: "release",
          orderNumber: target.orderNumber,
          items: target.items.map((i) => ({
            variantId: i.variantId,
            quantity: i.quantity,
          })),
          actorName: meta.actorName,
          actorId: meta.actorId,
        });
      }

      const historyEntry: OrderStatusHistoryEntry = {
        id: `sh-${target.orderNumber}-${target.statusHistory.length + 1}-${Date.now()}`,
        status: nextStatus,
        fromStatus,
        toStatus: nextStatus,
        reason: reasonText || undefined,
        note: reasonText
          ? `Status updated ${fromStatus} → ${nextStatus}: ${reasonText}`
          : `Status updated ${fromStatus} → ${nextStatus}`,
        actorName: meta.actorName,
        createdAt: nowIso,
      };

      const updatedOrder: StoredLocalOrder = {
        ...target,
        status: nextStatus,
        paymentStatus: nextPaymentStatus,
        cancelledAt: nextStatus === "cancelled" ? nowIso : target.cancelledAt,
        cancellationReason:
          nextStatus === "cancelled"
            ? reasonText || "Cancelled by staff"
            : target.cancellationReason,
        updatedAt: nowIso,
        statusHistory: [...target.statusHistory, historyEntry],
      };

      writeLocalOrdersStateSnapshot({
        ...currentState,
        orders: upsertLocalOrder(currentState.orders, updatedOrder),
      });
      return { ok: true, order: updatedOrder };
    },
    [recordOrderInventoryTransition, reloadInventory]
  );

  const updateSimulatedPaymentStatus = React.useCallback(
    async (
      orderNumber: string,
      nextPaymentStatus: PaymentStatus,
      meta: { actorName: string; reason?: string }
    ): Promise<OrderMutationResult> => {
      const normalized = orderNumber.trim().toUpperCase();

      if (IS_API_MODE) {
        try {
          const updated = await apiPatch<Order>(
            `/v1/admin/orders/${encodeURIComponent(normalized)}/payment-status`,
            {
              paymentStatus: nextPaymentStatus,
              note: meta.reason?.trim() || "",
            },
            { realm: "admin" }
          );
          setApiOrders((prev) =>
            prev.map((o) =>
              o.orderNumber.toUpperCase() === normalized ? updated : o
            )
          );
          return { ok: true, order: updated };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to update payment status."),
          };
        }
      }
      const currentState = readLocalOrdersStateSnapshot();
      const target =
        mergeOrdersList(currentState.orders).find(
          (o) => o.orderNumber.toUpperCase() === normalized
        ) ?? null;

      if (!target) {
        return { ok: false, error: `Order ${orderNumber} not found.` };
      }

      const prevPayment = target.paymentStatus;
      const nowIso = new Date().toISOString();
      const reasonText = meta.reason?.trim();

      const historyEntry: OrderStatusHistoryEntry = {
        id: `sh-${target.orderNumber}-pay-${Date.now()}`,
        status: target.status,
        reason: reasonText || undefined,
        note: `Simulated payment status updated: ${prevPayment} → ${nextPaymentStatus}${
          reasonText ? ` (${reasonText})` : ""
        }`,
        actorName: meta.actorName,
        createdAt: nowIso,
      };

      const updatedOrder: StoredLocalOrder = {
        ...target,
        paymentStatus: nextPaymentStatus,
        updatedAt: nowIso,
        statusHistory: [...target.statusHistory, historyEntry],
      };

      writeLocalOrdersStateSnapshot({
        ...currentState,
        orders: upsertLocalOrder(currentState.orders, updatedOrder),
      });
      return { ok: true, order: updatedOrder };
    },
    []
  );

  const addOrderNote = React.useCallback(
    async (
      orderNumber: string,
      note: { actorName: string; body: string }
    ): Promise<OrderMutationResult> => {
      const cleanBody = note.body.trim();
      if (!cleanBody) {
        return { ok: false, error: "Internal note cannot be empty." };
      }

      const normalized = orderNumber.trim().toUpperCase();

      if (IS_API_MODE) {
        try {
          const updated = await apiPost<Order>(
            `/v1/admin/orders/${encodeURIComponent(normalized)}/notes`,
            { body: cleanBody },
            { realm: "admin" }
          );
          setApiOrders((prev) =>
            prev.map((o) =>
              o.orderNumber.toUpperCase() === normalized ? updated : o
            )
          );
          return { ok: true, order: updated };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to add internal note."),
          };
        }
      }
      const currentState = readLocalOrdersStateSnapshot();
      const target =
        mergeOrdersList(currentState.orders).find(
          (o) => o.orderNumber.toUpperCase() === normalized
        ) ?? null;

      if (!target) {
        return { ok: false, error: `Order ${orderNumber} not found.` };
      }

      const nowIso = new Date().toISOString();
      const nextNote: OrderInternalNote = {
        id: `note-${target.orderNumber}-${Date.now()}`,
        actorName: note.actorName,
        body: cleanBody,
        createdAt: nowIso,
      };

      const updatedOrder: StoredLocalOrder = {
        ...target,
        internalNotes: [nextNote, ...(target.internalNotes ?? [])],
        updatedAt: nowIso,
      };

      writeLocalOrdersStateSnapshot({
        ...currentState,
        orders: upsertLocalOrder(currentState.orders, updatedOrder),
      });
      return { ok: true, order: updatedOrder };
    },
    []
  );

  const createShipment = React.useCallback(
    async (
      orderNumber: string,
      input: CreateShipmentInput
    ): Promise<ShipmentMutationResult> => {
      const normalized = orderNumber.trim().toUpperCase();

      if (IS_API_MODE) {
        try {
          const shipment = await apiPost<Shipment>(
            `/v1/admin/orders/${encodeURIComponent(normalized)}/shipments`,
            {
              warehouseId: input.warehouseId,
              carrier: input.carrier,
              trackingNumber: input.trackingNumber?.trim() || null,
              items: input.items,
            },
            { realm: "admin" }
          );
          const refreshedOrder = await apiGet<Order>(
            `/v1/admin/orders/${encodeURIComponent(normalized)}`,
            { realm: "admin" }
          );
          await reloadOrders();
          return { ok: true, shipment, order: refreshedOrder };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to create shipment."),
          };
        }
      }
      const currentState = readLocalOrdersStateSnapshot();
      const target =
        mergeOrdersList(currentState.orders).find(
          (o) => o.orderNumber.toUpperCase() === normalized
        ) ?? null;

      if (!target) {
        return { ok: false, error: `Order ${orderNumber} not found.` };
      }
      if (target.status === "cancelled") {
        return {
          ok: false,
          error: "Cannot create a shipment for a cancelled order.",
        };
      }

      const requestedByVariant = new Map<string, number>();
      for (const reqItem of input.items) {
        const qty = Math.trunc(reqItem.quantity);
        if (qty > 0) {
          requestedByVariant.set(
            reqItem.variantId,
            (requestedByVariant.get(reqItem.variantId) ?? 0) + qty
          );
        }
      }

      if (requestedByVariant.size === 0) {
        return {
          ok: false,
          error: "Select at least 1 unit to include in this shipment.",
        };
      }

      const shipmentItems: ShipmentItem[] = [];
      const updatedOrderItems: OrderItem[] = target.items.map((item) => {
        const reqQty = requestedByVariant.get(item.variantId) ?? 0;
        if (reqQty <= 0) return item;
        const remaining = Math.max(0, item.quantity - item.fulfilledQuantity);
        if (reqQty > remaining) {
          return item;
        }
        shipmentItems.push({
          orderItemId: item.id,
          variantId: item.variantId,
          sku: item.sku,
          productName: item.productName,
          quantity: reqQty,
        });
        return {
          ...item,
          fulfilledQuantity: item.fulfilledQuantity + reqQty,
        };
      });

      // Validate that every requested variant matched remaining unshipped quantity cleanly
      for (const [variantId, reqQty] of requestedByVariant.entries()) {
        const matchedItem = target.items.find((i) => i.variantId === variantId);
        const remaining = matchedItem
          ? Math.max(0, matchedItem.quantity - matchedItem.fulfilledQuantity)
          : 0;
        if (!matchedItem || reqQty > remaining) {
          return {
            ok: false,
            error: `Requested dispatch quantity (${reqQty}) exceeds remaining unshipped quantity (${remaining}) for SKU ${matchedItem?.sku ?? variantId}.`,
          };
        }
      }

      const allShipmentsMerged = mergeShipmentsList(currentState.shipments);
      const nowIso = new Date().toISOString();
      const trackingNumber =
        input.trackingNumber?.trim() ||
        generateTrackingNumber(
          input.carrier,
          allShipmentsMerged.length + Date.now()
        );
      const warehouse = WAREHOUSES.find((w) => w.id === input.warehouseId);
      const hubLocation = warehouse
        ? `${warehouse.city}, ${warehouse.state}`
        : "Newark, NJ";

      const shipmentId = `shp-${target.orderNumber.toLowerCase()}-${Date.now().toString(36)}`;
      const initialEvent: TrackingEvent = {
        id: `tev-${shipmentId}-1`,
        status: "label_created",
        location: hubLocation,
        description: `${input.carrier} shipping label created for ${shipmentItems.reduce((s, i) => s + i.quantity, 0)} unit(s).`,
        occurredAt: nowIso,
      };

      const newShipment: Shipment = {
        id: shipmentId,
        orderId: target.id,
        orderNumber: target.orderNumber,
        warehouseId: input.warehouseId,
        carrier: input.carrier,
        trackingNumber,
        status: "label_created",
        items: shipmentItems,
        events: [initialEvent],
        createdAt: nowIso,
      };

      const allFulfilled = updatedOrderItems.every(
        (i) => i.fulfilledQuantity >= i.quantity
      );
      const nextFulfillmentStatus = allFulfilled
        ? "fulfilled"
        : "partially_fulfilled";
      const nextOrderStatus: OrderStatus =
        target.status === "delivered" || target.status === "completed"
          ? target.status
          : allFulfilled
            ? "shipped"
            : "partially_shipped";

      const historyEntry: OrderStatusHistoryEntry = {
        id: `sh-${target.orderNumber}-shp-${Date.now()}`,
        status: nextOrderStatus,
        fromStatus: target.status,
        toStatus: nextOrderStatus,
        note: `Shipment created (${input.carrier} · ${trackingNumber}) from ${hubLocation}`,
        actorName: input.actorName,
        createdAt: nowIso,
      };

      const updatedOrder: StoredLocalOrder = {
        ...target,
        status: nextOrderStatus,
        fulfillmentStatus: nextFulfillmentStatus,
        items: updatedOrderItems,
        updatedAt: nowIso,
        statusHistory: [...target.statusHistory, historyEntry],
      };

      writeLocalOrdersStateSnapshot({
        orders: upsertLocalOrder(currentState.orders, updatedOrder),
        shipments: upsertLocalShipment(currentState.shipments, newShipment),
      });

      return { ok: true, shipment: newShipment, order: updatedOrder };
    },
    [reloadOrders]
  );

  const addShipmentTrackingEvent = React.useCallback(
    async (
      orderNumber: string,
      shipmentId: string,
      input: AddTrackingEventInput
    ): Promise<ShipmentMutationResult> => {
      const cleanLocation = input.location.trim();
      const cleanDescription = input.description.trim();
      if (!cleanLocation || !cleanDescription) {
        return {
          ok: false,
          error: "Location and event description are required.",
        };
      }

      if (IS_API_MODE) {
        try {
          const shipment = await apiPost<Shipment>(
            `/v1/admin/shipments/${encodeURIComponent(shipmentId)}/events`,
            {
              status: input.status,
              location: cleanLocation,
              description: cleanDescription,
            },
            { realm: "admin" }
          );
          const refreshedOrder = await apiGet<Order>(
            `/v1/admin/orders/${encodeURIComponent(orderNumber.trim().toUpperCase())}`,
            { realm: "admin" }
          );
          await reloadOrders();
          return { ok: true, shipment, order: refreshedOrder };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to add tracking event."),
          };
        }
      }

      const currentState = readLocalOrdersStateSnapshot();
      const allShipmentsMerged = mergeShipmentsList(currentState.shipments);
      const targetShipment = allShipmentsMerged.find(
        (s) => s.id === shipmentId
      );
      if (!targetShipment) {
        return { ok: false, error: "Shipment record not found." };
      }

      const normalizedOrder =
        orderNumber.trim().toUpperCase() ||
        targetShipment.orderNumber.toUpperCase();
      const targetOrder =
        mergeOrdersList(currentState.orders).find(
          (o) => o.orderNumber.toUpperCase() === normalizedOrder
        ) ?? null;

      if (!targetOrder) {
        return { ok: false, error: "Linked order record not found." };
      }

      const nowIso = new Date().toISOString();
      const nextEvent: TrackingEvent = {
        id: `tev-${shipmentId}-${targetShipment.events.length + 1}-${Date.now()}`,
        status: input.status,
        location: cleanLocation,
        description: cleanDescription,
        occurredAt: nowIso,
      };

      const updatedShipment: Shipment = {
        ...targetShipment,
        status: input.status,
        shippedAt:
          targetShipment.shippedAt ??
          (input.status === "picked_up" ||
          input.status === "in_transit" ||
          input.status === "out_for_delivery" ||
          input.status === "delivered"
            ? nowIso
            : undefined),
        deliveredAt:
          input.status === "delivered" ? nowIso : targetShipment.deliveredAt,
        events: [...targetShipment.events, nextEvent],
      };

      const nextShipmentsLocal = upsertLocalShipment(
        currentState.shipments,
        updatedShipment
      );
      const orderShipmentsAfter = mergeShipmentsList(nextShipmentsLocal).filter(
        (s) => s.orderId === targetOrder.id
      );

      const allDelivered =
        orderShipmentsAfter.length > 0 &&
        orderShipmentsAfter.every((s) => s.status === "delivered");

      let updatedOrder: StoredLocalOrder = {
        ...targetOrder,
        updatedAt: nowIso,
      };

      if (allDelivered && targetOrder.status === "shipped") {
        const deliveryEntry: OrderStatusHistoryEntry = {
          id: `sh-${targetOrder.orderNumber}-del-${Date.now()}`,
          status: "delivered",
          fromStatus: targetOrder.status,
          toStatus: "delivered",
          note: "All shipments delivered cleanly",
          actorName: input.actorName,
          createdAt: nowIso,
        };
        updatedOrder = {
          ...updatedOrder,
          status: "delivered",
          statusHistory: [...targetOrder.statusHistory, deliveryEntry],
        };
      }

      writeLocalOrdersStateSnapshot({
        orders: upsertLocalOrder(currentState.orders, updatedOrder),
        shipments: nextShipmentsLocal,
      });

      return { ok: true, shipment: updatedShipment, order: updatedOrder };
    },
    [reloadOrders]
  );

  const syncOrderReturnSettlement = React.useCallback(
    (
      orderNumber: string,
      input: SyncOrderReturnInput
    ): OrderMutationResult => {
      const normalized = orderNumber.trim().toUpperCase();
      const currentState = readLocalOrdersStateSnapshot();
      const target =
        mergeOrdersList(currentState.orders).find(
          (o) => o.orderNumber.toUpperCase() === normalized
        ) ?? null;

      if (!target) {
        return { ok: false, error: `Order ${orderNumber} not found.` };
      }

      const nowIso = new Date().toISOString();
      const isFullRefund =
        input.allItemsReturned || input.refundAmountCents >= target.totalCents;
      const nextPaymentStatus: PaymentStatus = isFullRefund
        ? "refunded"
        : "partially_refunded";
      const nextFulfillmentStatus = input.allItemsReturned
        ? "returned"
        : "partially_returned";

      const historyEntry: OrderStatusHistoryEntry = {
        id: `sh-${target.orderNumber}-rma-${Date.now()}`,
        status: target.status,
        note: `Simulated refund processed for ${input.rmaNumber} — order marked ${nextPaymentStatus} / ${nextFulfillmentStatus}`,
        actorName: input.actorName,
        createdAt: nowIso,
      };

      const updatedOrder: StoredLocalOrder = {
        ...target,
        paymentStatus: nextPaymentStatus,
        fulfillmentStatus: nextFulfillmentStatus,
        updatedAt: nowIso,
        statusHistory: [...target.statusHistory, historyEntry],
      };

      writeLocalOrdersStateSnapshot({
        ...currentState,
        orders: upsertLocalOrder(currentState.orders, updatedOrder),
      });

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

  const getShipmentsForOrder = React.useCallback(
    (orderId: string): Shipment[] => {
      return shipments.filter((shipment) => shipment.orderId === orderId);
    },
    [shipments]
  );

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
        shipments: shipments.filter((s) => s.orderId === matched.id),
      };
    },
    [orders, shipments]
  );

  const value = React.useMemo<OrdersContextValue>(
    () => ({
      orders,
      shipments,
      placeOrder,
      cancelOrder,
      getOrderByNumber,
      getCustomerOrders,
      trackOrder,
      getShipmentsForOrder,
      transitionOrderStatus,
      updateSimulatedPaymentStatus,
      addOrderNote,
      createShipment,
      addShipmentTrackingEvent,
      syncOrderReturnSettlement,
      reloadOrders,
    }),
    [
      orders,
      shipments,
      placeOrder,
      cancelOrder,
      getOrderByNumber,
      getCustomerOrders,
      trackOrder,
      getShipmentsForOrder,
      transitionOrderStatus,
      updateSimulatedPaymentStatus,
      addOrderNote,
      createShipment,
      addShipmentTrackingEvent,
      syncOrderReturnSettlement,
      reloadOrders,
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
    if (IS_API_MODE) {
      return {
        ...ctx,
        orders: [],
        shipments: [],
        getOrderByNumber: () => null,
        getCustomerOrders: () => [],
        getShipmentsForOrder: () => [],
        trackOrder: () => null,
      };
    }
    return {
      ...ctx,
      orders: SEEDED_ORDERS_SORTED,
      shipments: SEEDED_SHIPMENTS_SORTED,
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
      getShipmentsForOrder: (orderId: string) =>
        SEEDED_SHIPMENTS_SORTED.filter((s) => s.orderId === orderId),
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
          shipments: SEEDED_SHIPMENTS_SORTED.filter(
            (s) => s.orderId === matched.id
          ),
        };
      },
    };
  }, [ctx, isHydrated]);
}
