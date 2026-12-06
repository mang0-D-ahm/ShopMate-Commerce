"use client";

import * as React from "react";
import { toast } from "sonner";
import { INVENTORY_LEVELS, SHIPPING_METHODS } from "@/data/mock-db";
import { useIsHydrated } from "@/hooks/use-hydrated";
import {
  apiDelete,
  apiGet,
  apiPatch,
  apiPost,
  getErrorMessage,
  IS_API_MODE,
} from "@/lib/api-client";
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
const liveVariantStockMap = new Map<string, number>();

export function setLiveVariantStock(variantId: string, availableStock: number) {
  liveVariantStockMap.set(variantId, Math.max(0, availableStock));
}

export function getVariantAvailableStock(variantId: string): number {
  if (IS_API_MODE && liveVariantStockMap.has(variantId)) {
    return liveVariantStockMap.get(variantId) ?? 0;
  }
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
  addItem: (item: AddCartItemInput) => Promise<AddCartItemResult>;
  updateQuantity: (variantIdOrId: string, quantity: number) => Promise<void>;
  removeItem: (variantIdOrId: string) => Promise<void>;
  mergeCartItems: (incomingItems: CartItem[]) => Promise<MergeCartResult>;
  clearCart: () => Promise<void>;
  reloadCart: () => Promise<void>;
}

interface BackendCartItemOut {
  id: string;
  productId: string;
  productSlug: string;
  variantId: string;
  sku: string;
  productName: string;
  variantTitle: string;
  imageUrl: string;
  unitPriceCents: number;
  quantity: number;
  lineTotalCents: number;
  availableStock: number;
}

interface BackendCartOut {
  id: string | null;
  items: BackendCartItemOut[];
  itemCount: number;
  subtotalCents: number;
}

function mapBackendCartItems(payload: BackendCartOut): CartItem[] {
  return (payload.items ?? []).map((item) => {
    setLiveVariantStock(item.variantId, item.availableStock);
    return {
      id: item.id,
      productId: item.productId,
      productSlug: item.productSlug,
      variantId: item.variantId,
      sku: item.sku,
      productName: item.productName,
      variantTitle: item.variantTitle,
      imageUrl: item.imageUrl,
      unitPriceCents: item.unitPriceCents,
      quantity: item.quantity,
    };
  });
}

const CartContext = React.createContext<CartContextValue | null>(null);

export function CartProvider({ children }: { children: React.ReactNode }) {
  const storedItems = React.useSyncExternalStore(
    subscribeToCart,
    readCartSnapshot,
    getServerCartSnapshot
  );
  const selectedShippingMethodId = React.useSyncExternalStore(
    subscribeToShipping,
    readShippingSnapshot,
    getServerShippingSnapshot
  );
  const [apiItems, setApiItems] = React.useState<CartItem[]>(EMPTY_CART);
  const [isDrawerOpen, setIsDrawerOpen] = React.useState(false);

  const reloadCart = React.useCallback(async () => {
    if (!IS_API_MODE) return;
    try {
      const data = await apiGet<BackendCartOut>("/v1/store/cart/", {
        realm: "customer",
      });
      setApiItems(mapBackendCartItems(data));
    } catch {
      // Leave current cart items untouched if network is unavailable
    }
  }, []);

  React.useEffect(() => {
    if (!IS_API_MODE) return;
    const timer = window.setTimeout(() => {
      void reloadCart();
    }, 0);
    const handleAuthChanged = () => {
      void reloadCart();
    };
    window.addEventListener("shopmate:auth-changed", handleAuthChanged);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("shopmate:auth-changed", handleAuthChanged);
    };
  }, [reloadCart]);

  const items = IS_API_MODE ? apiItems : storedItems;

  const setSelectedShippingMethodId = React.useCallback((methodId: string) => {
    if (IS_API_MODE ? Boolean(methodId) : SHIPPING_METHODS.some((method) => method.id === methodId)) {
      writeShippingSnapshot(methodId);
    }
  }, []);

  const addItem = React.useCallback(
    async (input: AddCartItemInput): Promise<AddCartItemResult> => {
      const qtyToAdd = Math.max(1, Math.floor(input.quantity ?? 1));

      if (IS_API_MODE) {
        const prevItem = apiItems.find((i) => i.variantId === input.variantId);
        const prevQty = prevItem?.quantity ?? 0;
        try {
          const data = await apiPost<BackendCartOut>(
            "/v1/store/cart/items",
            { variantId: input.variantId, quantity: qtyToAdd },
            { realm: "customer" }
          );
          const nextItems = mapBackendCartItems(data);
          setApiItems(nextItems);
          const updatedItem = nextItems.find(
            (i) => i.variantId === input.variantId
          );
          const finalQuantity = updatedItem?.quantity ?? prevQty;
          const avail = liveVariantStockMap.get(input.variantId) ?? finalQuantity;
          const clamped = finalQuantity < prevQty + qtyToAdd;
          if (clamped) {
            toast.warning(`Maximum stock reached (${avail} available)`, {
              description: `${input.productName} (${input.variantTitle}) capped at ${avail} units.`,
            });
          }
          return {
            added: finalQuantity > prevQty,
            clamped,
            availableStock: avail,
            finalQuantity,
          };
        } catch (err) {
          toast.warning(getErrorMessage(err, `Unable to add ${input.productName}`));
          return {
            added: false,
            clamped: true,
            availableStock: 0,
            finalQuantity: prevQty,
          };
        }
      }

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
    [apiItems]
  );

  const updateQuantity = React.useCallback(
    async (variantIdOrId: string, quantity: number) => {
      if (IS_API_MODE) {
        const target = apiItems.find(
          (item) => item.variantId === variantIdOrId || item.id === variantIdOrId
        );
        const variantId = target?.variantId ?? variantIdOrId;
        const requestedQty = Math.floor(quantity);
        try {
          if (requestedQty <= 0) {
            const data = await apiDelete<BackendCartOut>(
              `/v1/store/cart/items/${encodeURIComponent(variantId)}`,
              { realm: "customer" }
            );
            setApiItems(mapBackendCartItems(data));
          } else {
            const data = await apiPatch<BackendCartOut>(
              `/v1/store/cart/items/${encodeURIComponent(variantId)}`,
              { quantity: requestedQty },
              { realm: "customer" }
            );
            const nextItems = mapBackendCartItems(data);
            setApiItems(nextItems);
            const updated = nextItems.find((i) => i.variantId === variantId);
            if (updated && updated.quantity < requestedQty) {
              toast.warning(`Only ${updated.quantity} in stock`, {
                description: `${updated.productName} quantity clamped to available inventory.`,
              });
            }
          }
        } catch (err) {
          toast.warning(getErrorMessage(err, "Unable to update cart quantity"));
        }
        return;
      }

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
    [apiItems]
  );

  const removeItem = React.useCallback(
    async (variantIdOrId: string) => {
      if (IS_API_MODE) {
        const target = apiItems.find(
          (item) => item.variantId === variantIdOrId || item.id === variantIdOrId
        );
        const variantId = target?.variantId ?? variantIdOrId;
        try {
          const data = await apiDelete<BackendCartOut>(
            `/v1/store/cart/items/${encodeURIComponent(variantId)}`,
            { realm: "customer" }
          );
          setApiItems(mapBackendCartItems(data));
        } catch (err) {
          toast.error(getErrorMessage(err, "Unable to remove item from cart"));
        }
        return;
      }

      const current = readCartSnapshot();
      const next = current.filter(
        (item) => item.variantId !== variantIdOrId && item.id !== variantIdOrId
      );
      writeCartSnapshot(next);
    },
    [apiItems]
  );

  const mergeCartItems = React.useCallback(
    async (incomingItems: CartItem[]): Promise<MergeCartResult> => {
      if (IS_API_MODE) {
        const prevMap = new Map(apiItems.map((i) => [i.variantId, i.quantity]));
        try {
          const data = await apiPost<BackendCartOut>(
            "/v1/store/cart/merge",
            {
              items: incomingItems.map((item) => ({
                variantId: item.variantId,
                quantity: Math.max(1, item.quantity),
              })),
            },
            { realm: "customer" }
          );
          const nextItems = mapBackendCartItems(data);
          setApiItems(nextItems);
          let addedCount = 0;
          let updatedCount = 0;
          for (const item of nextItems) {
            const before = prevMap.get(item.variantId);
            if (before === undefined) {
              addedCount += 1;
            } else if (before !== item.quantity) {
              updatedCount += 1;
            }
          }
          return {
            addedCount,
            updatedCount,
            clampedCount: 0,
            totalMergedItems: nextItems.length,
          };
        } catch (err) {
          toast.error(getErrorMessage(err, "Unable to merge cart"));
          return {
            addedCount: 0,
            updatedCount: 0,
            clampedCount: 0,
            totalMergedItems: apiItems.length,
          };
        }
      }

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
    [apiItems]
  );

  const clearCart = React.useCallback(async () => {
    if (IS_API_MODE) {
      try {
        await apiDelete("/v1/store/cart/", { realm: "customer" });
      } catch {
        // Ignore if cart is already empty
      }
      setApiItems(EMPTY_CART);
      return;
    }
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
      reloadCart,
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
      reloadCart,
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
