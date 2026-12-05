"use client";

import * as React from "react";

const WISHLIST_STORAGE_KEY = "shopmate_wishlist_v1";
const EMPTY_WISHLIST: string[] = [];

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
  const wishlistIds = React.useSyncExternalStore(
    subscribeToWishlist,
    readWishlistSnapshot,
    getServerWishlistSnapshot
  );

  const isWishlisted = React.useCallback(
    (productId: string) => wishlistIds.includes(productId),
    [wishlistIds]
  );

  const toggleWishlist = React.useCallback((productId: string): boolean => {
    const current = readWishlistSnapshot();
    const exists = current.includes(productId);
    const next = exists
      ? current.filter((id) => id !== productId)
      : [...current, productId];
    writeWishlistSnapshot(next);
    return !exists;
  }, []);

  const clearWishlist = React.useCallback(() => {
    writeWishlistSnapshot(EMPTY_WISHLIST);
  }, []);

  return {
    wishlistIds,
    isWishlisted,
    toggleWishlist,
    clearWishlist,
  };
}
