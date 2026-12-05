"use client";

import * as React from "react";
import type { CartItem } from "@/types/commerce";

const CART_STORAGE_KEY = "shopmate_cart_v1";
const EMPTY_CART: CartItem[] = [];

type Listener = () => void;
const listeners = new Set<Listener>();

let cachedRaw: string | null = null;
let cachedItems: CartItem[] = EMPTY_CART;

function emitCartChange() {
  for (const listener of listeners) {
    listener();
  }
}

function readCartSnapshot(): CartItem[] {
  if (typeof window === "undefined") {
    return EMPTY_CART;
  }
  try {
    const raw = window.localStorage.getItem(CART_STORAGE_KEY);
    if (raw === cachedRaw) {
      return cachedItems;
    }
    if (!raw) {
      cachedRaw = raw;
      cachedItems = EMPTY_CART;
      return cachedItems;
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      cachedRaw = raw;
      cachedItems = EMPTY_CART;
      return cachedItems;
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
    cachedRaw = raw;
    cachedItems = validItems;
    return cachedItems;
  } catch {
    cachedRaw = null;
    cachedItems = EMPTY_CART;
    return EMPTY_CART;
  }
}

function writeCartSnapshot(nextItems: CartItem[]) {
  if (typeof window === "undefined") {
    return;
  }
  try {
    const serialized = JSON.stringify(nextItems);
    cachedRaw = serialized;
    cachedItems = nextItems;
    window.localStorage.setItem(CART_STORAGE_KEY, serialized);
    emitCartChange();
  } catch {
    // Ignore storage quota or private-browsing errors cleanly
  }
}

function subscribeToCart(listener: Listener): () => void {
  listeners.add(listener);
  if (typeof window === "undefined") {
    return () => {
      listeners.delete(listener);
    };
  }
  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === CART_STORAGE_KEY) {
      listener();
    }
  };
  window.addEventListener("storage", handleStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", handleStorage);
  };
}

function getServerCartSnapshot(): CartItem[] {
  return EMPTY_CART;
}

export type AddCartItemInput = Omit<CartItem, "id" | "quantity"> & {
  id?: string;
  quantity?: number;
};

export interface CartContextValue {
  items: CartItem[];
  itemCount: number;
  subtotalCents: number;
  isDrawerOpen: boolean;
  setIsDrawerOpen: (open: boolean) => void;
  addItem: (item: AddCartItemInput) => void;
  updateQuantity: (variantIdOrId: string, quantity: number) => void;
  removeItem: (variantIdOrId: string) => void;
  clearCart: () => void;
}

const CartContext = React.createContext<CartContextValue | null>(null);

export function CartProvider({ children }: { children: React.ReactNode }) {
  const items = React.useSyncExternalStore(
    subscribeToCart,
    readCartSnapshot,
    getServerCartSnapshot
  );
  const [isDrawerOpen, setIsDrawerOpen] = React.useState(false);

  const addItem = React.useCallback((input: AddCartItemInput) => {
    const qtyToAdd = Math.max(1, Math.floor(input.quantity ?? 1));
    const current = readCartSnapshot();
    const existingIndex = current.findIndex(
      (item) => item.variantId === input.variantId
    );

    let next: CartItem[];
    if (existingIndex >= 0) {
      next = current.map((item, idx) =>
        idx === existingIndex
          ? { ...item, quantity: item.quantity + qtyToAdd }
          : item
      );
    } else {
      next = [
        ...current,
        {
          ...input,
          id: input.id ?? `cart-${input.variantId}`,
          quantity: qtyToAdd,
        },
      ];
    }
    writeCartSnapshot(next);
  }, []);

  const updateQuantity = React.useCallback(
    (variantIdOrId: string, quantity: number) => {
      const current = readCartSnapshot();
      const nextQty = Math.floor(quantity);
      const next =
        nextQty <= 0
          ? current.filter(
              (item) =>
                item.variantId !== variantIdOrId && item.id !== variantIdOrId
            )
          : current.map((item) =>
              item.variantId === variantIdOrId || item.id === variantIdOrId
                ? { ...item, quantity: nextQty }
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

  const clearCart = React.useCallback(() => {
    writeCartSnapshot(EMPTY_CART);
  }, []);

  const itemCount = React.useMemo(
    () => items.reduce((sum, item) => sum + item.quantity, 0),
    [items]
  );

  const subtotalCents = React.useMemo(
    () => items.reduce((sum, item) => sum + item.unitPriceCents * item.quantity, 0),
    [items]
  );

  const value = React.useMemo<CartContextValue>(
    () => ({
      items,
      itemCount,
      subtotalCents,
      isDrawerOpen,
      setIsDrawerOpen,
      addItem,
      updateQuantity,
      removeItem,
      clearCart,
    }),
    [
      items,
      itemCount,
      subtotalCents,
      isDrawerOpen,
      addItem,
      updateQuantity,
      removeItem,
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
  return ctx;
}
