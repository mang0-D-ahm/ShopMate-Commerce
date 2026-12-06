"use client";

import * as React from "react";
import { apiDelete, apiGet, apiPost, IS_API_MODE } from "@/lib/api-client";

const WISHLIST_STORAGE_KEY = "shopmate_wishlist_v1";
const EMPTY_WISHLIST: string[] = [];

const apiWishlistListeners = new Set<() => void>();
let apiWishlistIds: string[] = EMPTY_WISHLIST;
let apiWishlistLoaded = false;

function emitApiWishlist() {
  for (const l of apiWishlistListeners) l();
}

async function fetchApiWishlist() {
  if (!IS_API_MODE || typeof window === "undefined") return;
  try {
    const items = await apiGet<Array<{ productId: string }>>(
      "/v1/account/wishlist",
      { realm: "customer" }
    );
    apiWishlistIds = items.map((i) => i.productId);
  } catch {
    // Unauthenticated customer falls back cleanly to localStorage wishlist
    apiWishlistIds = readWishlistSnapshot();
  }
  apiWishlistLoaded = true;
  emitApiWishlist();
}

function subscribeApiWishlist(listener: () => void): () => void {
  apiWishlistListeners.add(listener);
  return () => {
    apiWishlistListeners.delete(listener);
  };
}

function getApiWishlistSnapshot(): string[] {
  return apiWishlistIds;
}

function getServerWishlistSnapshotSafe(): string[] {
  return EMPTY_WISHLIST;
}

type Listener = () => void;
const listeners = new Set<Listener>();

let cachedRaw: string | null = null;
let cachedIds: string[] = EMPTY_WISHLIST;

function emitWishlistChange() {
  for (const listener of listeners) {
    listener();
  }
}

function readWishlistSnapshot(): string[] {
  if (typeof window === "undefined") {
    return EMPTY_WISHLIST;
  }
  try {
    const raw = window.localStorage.getItem(WISHLIST_STORAGE_KEY);
    if (raw === cachedRaw) {
      return cachedIds;
    }
    if (!raw) {
      cachedRaw = raw;
      cachedIds = EMPTY_WISHLIST;
      return cachedIds;
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      cachedRaw = raw;
      cachedIds = EMPTY_WISHLIST;
      return cachedIds;
    }
    const valid = parsed.filter((id): id is string => typeof id === "string");
    cachedRaw = raw;
    cachedIds = valid;
    return cachedIds;
  } catch {
    cachedRaw = null;
    cachedIds = EMPTY_WISHLIST;
    return EMPTY_WISHLIST;
  }
}

function writeWishlistSnapshot(nextIds: string[]) {
  if (typeof window === "undefined") {
    return;
  }
  try {
    const serialized = JSON.stringify(nextIds);
    cachedRaw = serialized;
    cachedIds = nextIds;
    window.localStorage.setItem(WISHLIST_STORAGE_KEY, serialized);
    emitWishlistChange();
  } catch {
    // Ignore storage quota or private-browsing errors cleanly
  }
}

function subscribeToWishlist(listener: Listener): () => void {
  listeners.add(listener);
  if (typeof window === "undefined") {
    return () => {
      listeners.delete(listener);
    };
  }
  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === WISHLIST_STORAGE_KEY) {
      listener();
    }
  };
  window.addEventListener("storage", handleStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", handleStorage);
  };
}

function getServerWishlistSnapshot(): string[] {
  return EMPTY_WISHLIST;
}

export function useWishlist() {
  const localIds = React.useSyncExternalStore(
    subscribeToWishlist,
    readWishlistSnapshot,
    getServerWishlistSnapshot
  );
  const liveIds = React.useSyncExternalStore(
    subscribeApiWishlist,
    getApiWishlistSnapshot,
    getServerWishlistSnapshotSafe
  );

  React.useEffect(() => {
    if (!IS_API_MODE) return;
    if (!apiWishlistLoaded) {
      void fetchApiWishlist();
    }
    const onAuthChanged = () => {
      void fetchApiWishlist();
    };
    window.addEventListener("shopmate:auth-changed", onAuthChanged);
    return () => {
      window.removeEventListener("shopmate:auth-changed", onAuthChanged);
    };
  }, []);

  const wishlistIds = IS_API_MODE ? liveIds : localIds;

  const isWishlisted = React.useCallback(
    (productId: string) => wishlistIds.includes(productId),
    [wishlistIds]
  );

  const toggleWishlist = React.useCallback((productId: string): boolean => {
    if (IS_API_MODE) {
      const exists = apiWishlistIds.includes(productId);
      const next = exists
        ? apiWishlistIds.filter((id) => id !== productId)
        : [...apiWishlistIds, productId];
      apiWishlistIds = next;
      emitApiWishlist();
      if (exists) {
        void apiDelete(
          `/v1/account/wishlist/${encodeURIComponent(productId)}`,
          { realm: "customer" }
        ).catch(() => {
          // Persist guest fallback cleanly
          writeWishlistSnapshot(next);
        });
      } else {
        void apiPost(
          `/v1/account/wishlist/${encodeURIComponent(productId)}`,
          {},
          { realm: "customer" }
        ).catch(() => {
          writeWishlistSnapshot(next);
        });
      }
      return !exists;
    }

    const current = readWishlistSnapshot();
    const exists = current.includes(productId);
    const next = exists
      ? current.filter((id) => id !== productId)
      : [...current, productId];
    writeWishlistSnapshot(next);
    return !exists;
  }, []);

  const clearWishlist = React.useCallback(() => {
    if (IS_API_MODE) {
      const prev = [...apiWishlistIds];
      apiWishlistIds = EMPTY_WISHLIST;
      emitApiWishlist();
      for (const id of prev) {
        void apiDelete(`/v1/account/wishlist/${encodeURIComponent(id)}`, {
          realm: "customer",
        }).catch(() => {});
      }
      writeWishlistSnapshot(EMPTY_WISHLIST);
      return;
    }
    writeWishlistSnapshot(EMPTY_WISHLIST);
  }, []);

  return {
    wishlistIds,
    isWishlisted,
    toggleWishlist,
    clearWishlist,
  };
}
