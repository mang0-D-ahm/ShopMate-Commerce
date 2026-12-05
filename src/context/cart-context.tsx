"use client";

import * as React from "react";
import { toast } from "sonner";
import { INVENTORY_LEVELS, SHIPPING_METHODS } from "@/data/mock-db";
import { useIsHydrated } from "@/hooks/use-hydrated";
import type { CartItem } from "@/types/commerce";

const CART_STORAGE_KEY = "shopmate_cart_v1";
const SHIPPING_STORAGE_KEY = "shopmate_shipping_method_v1";
const DEFAULT_SHIPPING_METHOD_ID = SHIPPING_METHODS[0]?.id ?? "ship-standard";
const EMPTY_CART: CartItem[] = [];

type Listener = () => void;
const cartListeners = new Set<Listener>();
const shippingListeners = new Set<Listener>();

let cachedCartRaw: string | null = null;
let cachedCartItems: CartItem[] = EMPTY_CART;

export function getVariantAvailableStock(variantId: string): number {
  return INVENTORY_LEVELS.filter((lvl) => lvl.variantId === variantId).reduce(
    (sum, lvl) => sum + Math.max(0, lvl.onHand - lvl.reserved),
    0
  );
}

export function getVariantReorderPoint(variantId: string): number {
  return INVENTORY_LEVELS.filter((lvl) => lvl.variantId === variantId).reduce(
    (max, lvl) => Math.max(max, lvl.reorderPoint),
    0
  );
}

function emitCartChange() {
  for (const listener of cartListeners) {
    listener();
  }
}

function emitShippingChange() {
  for (const listener of shippingListeners) {
    listener();
  }
}

function readCartSnapshot(): CartItem[] {
  if (typeof window === "undefined") {
    return EMPTY_CART;
  }
  try {
    const raw = window.localStorage.getItem(CART_STORAGE_KEY);
    if (raw === cachedCartRaw) {
      return cachedCartItems;
    }
    if (!raw) {
      cachedCartRaw = raw;
      cachedCartItems = EMPTY_CART;
      return cachedCartItems;
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      cachedCartRaw = raw;
      cachedCartItems = EMPTY_CART;
      return cachedCartItems;
    }
    const validItems = parsed.filter(
      (entry): entry is CartItem =>
        Boolean(entry) &&
        typeof entry === "object" &&
        typeof (entry as CartItem).variantId === "string" &&
        typeof (entry as CartItem).productName === "string" &&
        typeof (entry as CartItem).unitPriceCents === "number" &&
        typeof (entry as CartItem).quantity === "number" &&
        (entry as CartItem).quantity > 0
    );
    cachedCartRaw = raw;
    cachedCartItems = validItems;
    return cachedCartItems;
  } catch {
    cachedCartRaw = null;
    cachedCartItems = EMPTY_CART;
    return EMPTY_CART;
  }
}

function writeCartSnapshot(nextItems: CartItem[]) {
  if (typeof window === "undefined") {
    return;
  }
  try {
    const serialized = JSON.stringify(nextItems);
    cachedCartRaw = serialized;
    cachedCartItems = nextItems;
    window.localStorage.setItem(CART_STORAGE_KEY, serialized);
    emitCartChange();
  } catch {
    // Ignore storage quota or private-browsing errors cleanly
  }
}

function subscribeToCart(listener: Listener): () => void {
  cartListeners.add(listener);
  if (typeof window === "undefined") {
    return () => {
      cartListeners.delete(listener);
    };
  }
  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === CART_STORAGE_KEY) {
      listener();
    }
  };
  window.addEventListener("storage", handleStorage);
  return () => {
    cartListeners.delete(listener);
    window.removeEventListener("storage", handleStorage);
  };
}

function getServerCartSnapshot(): CartItem[] {
  return EMPTY_CART;
}

function readShippingSnapshot(): string {
  if (typeof window === "undefined") {
    return DEFAULT_SHIPPING_METHOD_ID;
  }
  try {
    const stored = window.localStorage.getItem(SHIPPING_STORAGE_KEY);
    if (stored && SHIPPING_METHODS.some((m) => m.id === stored)) {
      return stored;
    }
    return DEFAULT_SHIPPING_METHOD_ID;
  } catch {
    return DEFAULT_SHIPPING_METHOD_ID;
  }
}

function writeShippingSnapshot(methodId: string) {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.setItem(SHIPPING_STORAGE_KEY, methodId);
    emitShippingChange();
  } catch {
    // Ignore storage errors cleanly
  }
}

function subscribeToShipping(listener: Listener): () => void {
  shippingListeners.add(listener);
  if (typeof window === "undefined") {
    return () => {
      shippingListeners.delete(listener);
    };
  }
  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === SHIPPING_STORAGE_KEY) {
      listener();
    }
  };
  window.addEventListener("storage", handleStorage);
  return () => {
    shippingListeners.delete(listener);
    window.removeEventListener("storage", handleStorage);
  };
}

function getServerShippingSnapshot(): string {
  return DEFAULT_SHIPPING_METHOD_ID;
}

export type AddCartItemInput = Omit<CartItem, "id" | "quantity"> & {
  id?: string;
  quantity?: number;
};

export interface AddCartItemResult {
  added: boolean;
  clamped: boolean;
  availableStock: number;
  finalQuantity: number;
}

export interface MergeCartResult {
  addedCount: number;
  updatedCount: number;
  clampedCount: number;
  totalMergedItems: number;
}

export interface CartContextValue {
  items: CartItem[];
  itemCount: number;
  subtotalCents: number;
  isDrawerOpen: boolean;
  setIsDrawerOpen: (open: boolean) => void;
  selectedShippingMethodId: string;
  setSelectedShippingMethodId: (methodId: string) => void;
  addItem: (item: AddCartItemInput) => AddCartItemResult;
  updateQuantity: (variantIdOrId: string, quantity: number) => void;
  removeItem: (variantIdOrId: string) => void;
  mergeCartItems: (incomingItems: CartItem[]) => MergeCartResult;
  clearCart: () => void;
}

const CartContext = React.createContext<CartContextValue | null>(null);

export function CartProvider({ children }: { children: React.ReactNode }) {
  const items = React.useSyncExternalStore(
    subscribeToCart,
    readCartSnapshot,
    getServerCartSnapshot
  );
  const selectedShippingMethodId = React.useSyncExternalStore(
    subscribeToShipping,
    readShippingSnapshot,
    getServerShippingSnapshot
  );
  const [isDrawerOpen, setIsDrawerOpen] = React.useState(false);

  const setSelectedShippingMethodId = React.useCallback((methodId: string) => {
    if (SHIPPING_METHODS.some((method) => method.id === methodId)) {
      writeShippingSnapshot(methodId);
    }
  }, []);

  const addItem = React.useCallback(
    (input: AddCartItemInput): AddCartItemResult => {
      const qtyToAdd = Math.max(1, Math.floor(input.quantity ?? 1));
      const availableStock = getVariantAvailableStock(input.variantId);
      const current = readCartSnapshot();
      const existingIndex = current.findIndex(
        (item) => item.variantId === input.variantId
      );
      const existingQty =
        existingIndex >= 0 ? current[existingIndex].quantity : 0;

      if (availableStock <= 0) {
        toast.warning(`${input.productName} is currently out of stock`);
        return {
          added: false,
          clamped: true,
          availableStock: 0,
          finalQuantity: existingQty,
        };
      }

      const desiredTotal = existingQty + qtyToAdd;
      const clamped = desiredTotal > availableStock;
      const finalQuantity = Math.min(desiredTotal, availableStock);

      if (clamped) {
        toast.warning(`Maximum stock reached (${availableStock} available)`, {
          description: `${input.productName} (${input.variantTitle}) capped at ${availableStock} units.`,
        });
      }

      let next: CartItem[];
      if (existingIndex >= 0) {
        next = current.map((item, idx) =>
          idx === existingIndex ? { ...item, quantity: finalQuantity } : item
        );
      } else {
        next = [
          ...current,
          {
            ...input,
            id: input.id ?? `cart-${input.variantId}`,
            quantity: finalQuantity,
          },
        ];
      }

      writeCartSnapshot(next);
      return {
        added: finalQuantity > existingQty,
        clamped,
        availableStock,
        finalQuantity,
      };
    },
    []
  );

  const updateQuantity = React.useCallback(
    (variantIdOrId: string, quantity: number) => {
      const current = readCartSnapshot();
      const targetItem = current.find(
        (item) => item.variantId === variantIdOrId || item.id === variantIdOrId
      );
      if (!targetItem) return;

      const requestedQty = Math.floor(quantity);
      if (requestedQty <= 0) {
        writeCartSnapshot(
          current.filter(
            (item) =>
              item.variantId !== variantIdOrId && item.id !== variantIdOrId
          )
        );
        return;
      }

      const availableStock = getVariantAvailableStock(targetItem.variantId);
      if (availableStock <= 0) {
        toast.warning(`${targetItem.productName} is now out of stock`);
        writeCartSnapshot(
          current.filter((item) => item.variantId !== targetItem.variantId)
        );
        return;
      }

      const finalQuantity = Math.min(requestedQty, availableStock);
      if (requestedQty > availableStock) {
        toast.warning(`Only ${availableStock} in stock`, {
          description: `${targetItem.productName} quantity clamped to available inventory.`,
        });
      }

      const next = current.map((item) =>
        item.variantId === targetItem.variantId
          ? { ...item, quantity: finalQuantity }
          : item
      );
      writeCartSnapshot(next);
    },
    []
  );

  const removeItem = React.useCallback((variantIdOrId: string) => {
    const current = readCartSnapshot();
    const next = current.filter(
      (item) => item.variantId !== variantIdOrId && item.id !== variantIdOrId
    );
    writeCartSnapshot(next);
  }, []);

  const mergeCartItems = React.useCallback(
    (incomingItems: CartItem[]): MergeCartResult => {
      const current = readCartSnapshot();
      const mergedMap = new Map<string, CartItem>(
        current.map((item) => [item.variantId, { ...item }])
      );

      let addedCount = 0;
      let updatedCount = 0;
      let clampedCount = 0;

      for (const incoming of incomingItems) {
        const availableStock = getVariantAvailableStock(incoming.variantId);
        if (availableStock <= 0) {
          clampedCount += 1;
          continue;
        }

        const existing = mergedMap.get(incoming.variantId);
        if (existing) {
          const sumQty = existing.quantity + incoming.quantity;
          const finalQty = Math.min(sumQty, availableStock);
          if (sumQty > availableStock) {
            clampedCount += 1;
          }
          mergedMap.set(incoming.variantId, {
            ...existing,
            quantity: finalQty,
          });
          updatedCount += 1;
        } else {
          const finalQty = Math.min(
            Math.max(1, incoming.quantity),
            availableStock
          );
          if (incoming.quantity > availableStock) {
            clampedCount += 1;
          }
          mergedMap.set(incoming.variantId, {
            ...incoming,
            id: incoming.id || `cart-${incoming.variantId}`,
            quantity: finalQty,
          });
          addedCount += 1;
        }
      }

      writeCartSnapshot(Array.from(mergedMap.values()));

      return {
        addedCount,
        updatedCount,
        clampedCount,
        totalMergedItems: addedCount + updatedCount,
      };
    },
    []
  );

  const clearCart = React.useCallback(() => {
    writeCartSnapshot(EMPTY_CART);
  }, []);

  const itemCount = React.useMemo(
    () => items.reduce((sum, item) => sum + item.quantity, 0),
    [items]
  );

  const subtotalCents = React.useMemo(
    () =>
      items.reduce(
        (sum, item) => sum + item.unitPriceCents * item.quantity,
        0
      ),
    [items]
  );

  const value = React.useMemo<CartContextValue>(
    () => ({
      items,
      itemCount,
      subtotalCents,
      isDrawerOpen,
      setIsDrawerOpen,
      selectedShippingMethodId,
      setSelectedShippingMethodId,
      addItem,
      updateQuantity,
      removeItem,
      mergeCartItems,
      clearCart,
    }),
    [
      items,
      itemCount,
      subtotalCents,
      isDrawerOpen,
      selectedShippingMethodId,
      setSelectedShippingMethodId,
      addItem,
      updateQuantity,
      removeItem,
      mergeCartItems,
      clearCart,
    ]
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const ctx = React.useContext(CartContext);
  if (!ctx) {
    throw new Error("useCart must be used within a CartProvider");
  }
  const isHydrated = useIsHydrated();

  return React.useMemo<CartContextValue>(() => {
    if (isHydrated) {
      return ctx;
    }
    return {
      ...ctx,
      items: EMPTY_CART,
      itemCount: 0,
      subtotalCents: 0,
      selectedShippingMethodId: DEFAULT_SHIPPING_METHOD_ID,
    };
  }, [ctx, isHydrated]);
}
