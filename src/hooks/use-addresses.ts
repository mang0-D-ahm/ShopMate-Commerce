"use client";

import * as React from "react";
import { useAuth } from "@/context/auth-context";
import { ADDRESSES } from "@/data/mock-db";
import { useIsHydrated } from "@/hooks/use-hydrated";
import {
  apiDelete,
  apiGet,
  apiPatch,
  apiPost,
  getErrorMessage,
  IS_API_MODE,
} from "@/lib/api-client";
import type { Address } from "@/types/commerce";

const ADDRESSES_STORAGE_KEY = "shopmate_addresses_v1";

interface StoredAddressState {
  upserts: Address[];
  deletedIds: string[];
}

const EMPTY_STORED_STATE: StoredAddressState = {
  upserts: [],
  deletedIds: [],
};

const SEEDED_ADDRESSES: Address[] = [...ADDRESSES];

type Listener = () => void;
const listeners = new Set<Listener>();

let cachedRaw: string | null = null;
let cachedState: StoredAddressState = EMPTY_STORED_STATE;

function emitAddressesChange() {
  for (const listener of listeners) {
    listener();
  }
}

function isValidAddress(entry: unknown): entry is Address {
  if (!entry || typeof entry !== "object") return false;
  const candidate = entry as Address;
  return (
    typeof candidate.id === "string" &&
    typeof candidate.userId === "string" &&
    typeof candidate.fullName === "string" &&
    typeof candidate.line1 === "string" &&
    typeof candidate.city === "string" &&
    typeof candidate.state === "string" &&
    typeof candidate.postalCode === "string"
  );
}

function readAddressStoreSnapshot(): StoredAddressState {
  if (typeof window === "undefined") {
    return EMPTY_STORED_STATE;
  }
  try {
    const raw = window.localStorage.getItem(ADDRESSES_STORAGE_KEY);
    if (raw === cachedRaw) {
      return cachedState;
    }
    if (!raw) {
      cachedRaw = raw;
      cachedState = EMPTY_STORED_STATE;
      return cachedState;
    }
    const parsed: unknown = JSON.parse(raw);

    // Support either { upserts, deletedIds } or a raw Address[] snapshot
    if (Array.isArray(parsed)) {
      const valid = parsed.filter(isValidAddress);
      const presentIds = new Set(valid.map((a) => a.id));
      const deletedIds = SEEDED_ADDRESSES.filter(
        (s) => !presentIds.has(s.id)
      ).map((s) => s.id);
      cachedRaw = raw;
      cachedState = { upserts: valid, deletedIds };
      return cachedState;
    }

    if (parsed && typeof parsed === "object") {
      const obj = parsed as Partial<StoredAddressState>;
      const upserts = Array.isArray(obj.upserts)
        ? obj.upserts.filter(isValidAddress)
        : [];
      const deletedIds = Array.isArray(obj.deletedIds)
        ? obj.deletedIds.filter((id): id is string => typeof id === "string")
        : [];
      cachedRaw = raw;
      cachedState = { upserts, deletedIds };
      return cachedState;
    }

    cachedRaw = raw;
    cachedState = EMPTY_STORED_STATE;
    return cachedState;
  } catch {
    cachedRaw = null;
    cachedState = EMPTY_STORED_STATE;
    return EMPTY_STORED_STATE;
  }
}

function writeAddressStoreSnapshot(nextState: StoredAddressState) {
  if (typeof window === "undefined") {
    return;
  }
  try {
    const serialized = JSON.stringify(nextState);
    cachedRaw = serialized;
    cachedState = nextState;
    window.localStorage.setItem(ADDRESSES_STORAGE_KEY, serialized);
    emitAddressesChange();
  } catch {
    // Ignore storage errors cleanly
  }
}

function subscribeToAddresses(listener: Listener): () => void {
  listeners.add(listener);
  if (typeof window === "undefined") {
    return () => {
      listeners.delete(listener);
    };
  }
  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === ADDRESSES_STORAGE_KEY) {
      listener();
    }
  };
  window.addEventListener("storage", handleStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", handleStorage);
  };
}

function getServerAddressSnapshot(): StoredAddressState {
  return EMPTY_STORED_STATE;
}

function mergeAddresses(state: StoredAddressState): Address[] {
  const deletedSet = new Set(state.deletedIds);
  const byId = new Map<string, Address>();
  for (const seeded of SEEDED_ADDRESSES) {
    if (!deletedSet.has(seeded.id)) {
      byId.set(seeded.id, seeded);
    }
  }
  for (const local of state.upserts) {
    if (!deletedSet.has(local.id)) {
      byId.set(local.id, local);
    }
  }
  return Array.from(byId.values());
}

function filterAndSortForUser(list: Address[], userId: string): Address[] {
  return list
    .filter((addr) => addr.userId === userId)
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
}

export interface AddressInput {
  label?: string;
  fullName: string;
  line1: string;
  line2?: string;
  city: string;
  state: string;
  postalCode: string;
  phone: string;
  isDefault?: boolean;
}

export type AddressActionResult =
  | { ok: true; address: Address }
  | { ok: false; error: string };

const EMPTY_ADDRESSES: Address[] = [];
let apiAddresses: Address[] = EMPTY_ADDRESSES;
const apiAddressListeners = new Set<() => void>();

function emitApiAddresses() {
  for (const l of apiAddressListeners) l();
}

function subscribeApiAddresses(listener: () => void): () => void {
  apiAddressListeners.add(listener);
  return () => {
    apiAddressListeners.delete(listener);
  };
}

function getApiAddressesSnapshot(): Address[] {
  return apiAddresses;
}

function getServerApiAddressesSnapshot(): Address[] {
  return EMPTY_ADDRESSES;
}

async function fetchApiAddresses() {
  if (!IS_API_MODE || typeof window === "undefined") return;
  try {
    const res = await apiGet<Address[]>("/v1/account/addresses", {
      realm: "customer",
    });
    apiAddresses = res;
    emitApiAddresses();
  } catch {
    apiAddresses = EMPTY_ADDRESSES;
    emitApiAddresses();
  }
}

export function useAddresses(userIdOverride?: string) {
  const { currentUser } = useAuth();
  const isHydrated = useIsHydrated();
  const targetUserId = userIdOverride ?? currentUser?.id ?? "cust-01";

  const storedState = React.useSyncExternalStore(
    subscribeToAddresses,
    readAddressStoreSnapshot,
    getServerAddressSnapshot
  );
  const liveAddresses = React.useSyncExternalStore(
    subscribeApiAddresses,
    getApiAddressesSnapshot,
    getServerApiAddressesSnapshot
  );

  React.useEffect(() => {
    if (!IS_API_MODE) return;
    if (!currentUser || currentUser.userType !== "customer") {
      apiAddresses = EMPTY_ADDRESSES;
      emitApiAddresses();
      return;
    }
    void fetchApiAddresses();
  }, [currentUser]);

  const effectiveAddresses = React.useMemo(() => {
    if (IS_API_MODE) {
      return isHydrated ? liveAddresses : EMPTY_ADDRESSES;
    }
    const all = isHydrated ? mergeAddresses(storedState) : SEEDED_ADDRESSES;
    return filterAndSortForUser(all, targetUserId);
  }, [isHydrated, liveAddresses, storedState, targetUserId]);

  const addAddress = React.useCallback(
    async (input: AddressInput): Promise<AddressActionResult> => {
      if (IS_API_MODE) {
        try {
          const created = await apiPost<Address>(
            "/v1/account/addresses",
            {
              label: input.label?.trim() || null,
              fullName: input.fullName.trim(),
              line1: input.line1.trim(),
              line2: input.line2?.trim() || null,
              city: input.city.trim(),
              state: input.state.trim().toUpperCase(),
              postalCode: input.postalCode.trim(),
              country: "US",
              phone: input.phone.trim(),
              isDefault: Boolean(input.isDefault),
            },
            { realm: "customer" }
          );
          await fetchApiAddresses();
          return { ok: true, address: created };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to save address."),
          };
        }
      }

      const currentState = readAddressStoreSnapshot();
      const merged = mergeAddresses(currentState);
      const userAddresses = merged.filter((a) => a.userId === targetUserId);

      const shouldBeDefault =
        Boolean(input.isDefault) || userAddresses.length === 0;

      const newAddress: Address = {
        id: `addr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        userId: targetUserId,
        label: input.label?.trim() || undefined,
        fullName: input.fullName.trim(),
        line1: input.line1.trim(),
        line2: input.line2?.trim() || undefined,
        city: input.city.trim(),
        state: input.state.trim().toUpperCase(),
        postalCode: input.postalCode.trim(),
        country: "US",
        phone: input.phone.trim(),
        isDefault: shouldBeDefault,
      };

      const nextById = new Map<string, Address>();
      for (const existing of currentState.upserts) {
        nextById.set(existing.id, existing);
      }

      if (shouldBeDefault) {
        for (const addr of userAddresses) {
          if (addr.isDefault) {
            nextById.set(addr.id, { ...addr, isDefault: false });
          }
        }
      }

      nextById.set(newAddress.id, newAddress);

      writeAddressStoreSnapshot({
        upserts: Array.from(nextById.values()),
        deletedIds: currentState.deletedIds,
      });

      return { ok: true, address: newAddress };
    },
    [targetUserId]
  );

  const updateAddress = React.useCallback(
    async (
      addressId: string,
      input: AddressInput
    ): Promise<AddressActionResult> => {
      if (IS_API_MODE) {
        try {
          const updated = await apiPatch<Address>(
            `/v1/account/addresses/${encodeURIComponent(addressId)}`,
            {
              label: input.label?.trim() || null,
              fullName: input.fullName.trim(),
              line1: input.line1.trim(),
              line2: input.line2?.trim() || null,
              city: input.city.trim(),
              state: input.state.trim().toUpperCase(),
              postalCode: input.postalCode.trim(),
              phone: input.phone.trim(),
              isDefault: input.isDefault,
            },
            { realm: "customer" }
          );
          await fetchApiAddresses();
          return { ok: true, address: updated };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to update address."),
          };
        }
      }

      const currentState = readAddressStoreSnapshot();
      const merged = mergeAddresses(currentState);
      const existing = merged.find(
        (a) => a.id === addressId && a.userId === targetUserId
      );

      if (!existing) {
        return { ok: false, error: "Address not found." };
      }

      const userAddresses = merged.filter((a) => a.userId === targetUserId);
      const otherAddresses = userAddresses.filter((a) => a.id !== addressId);

      // Keep at least one default if the user only has this address
      const nextIsDefault =
        otherAddresses.length === 0
          ? true
          : (input.isDefault ?? existing.isDefault);

      const updated: Address = {
        ...existing,
        label: input.label?.trim() || undefined,
        fullName: input.fullName.trim(),
        line1: input.line1.trim(),
        line2: input.line2?.trim() || undefined,
        city: input.city.trim(),
        state: input.state.trim().toUpperCase(),
        postalCode: input.postalCode.trim(),
        country: "US",
        phone: input.phone.trim(),
        isDefault: nextIsDefault,
      };

      const nextById = new Map<string, Address>();
      for (const entry of currentState.upserts) {
        nextById.set(entry.id, entry);
      }

      if (nextIsDefault) {
        for (const other of otherAddresses) {
          if (other.isDefault) {
            nextById.set(other.id, { ...other, isDefault: false });
          }
        }
      } else if (existing.isDefault && otherAddresses.length > 0) {
        // Promote first remaining address to default if user unchecked default
        const promoted = otherAddresses[0];
        nextById.set(promoted.id, { ...promoted, isDefault: true });
      }

      nextById.set(updated.id, updated);

      writeAddressStoreSnapshot({
        upserts: Array.from(nextById.values()),
        deletedIds: currentState.deletedIds,
      });

      return { ok: true, address: updated };
    },
    [targetUserId]
  );

  const deleteAddress = React.useCallback(
    async (addressId: string): Promise<boolean> => {
      if (IS_API_MODE) {
        try {
          await apiDelete(
            `/v1/account/addresses/${encodeURIComponent(addressId)}`,
            { realm: "customer" }
          );
          await fetchApiAddresses();
          return true;
        } catch {
          return false;
        }
      }

      const currentState = readAddressStoreSnapshot();
      const merged = mergeAddresses(currentState);
      const target = merged.find(
        (a) => a.id === addressId && a.userId === targetUserId
      );
      if (!target) return false;

      const remainingUserAddresses = merged.filter(
        (a) => a.userId === targetUserId && a.id !== addressId
      );

      const nextUpserts = currentState.upserts.filter(
        (a) => a.id !== addressId
      );
      const nextById = new Map<string, Address>(
        nextUpserts.map((a) => [a.id, a])
      );

      if (
        target.isDefault &&
        remainingUserAddresses.length > 0 &&
        !remainingUserAddresses.some((a) => a.isDefault)
      ) {
        const promoted = remainingUserAddresses[0];
        nextById.set(promoted.id, { ...promoted, isDefault: true });
      }

      const isSeeded = SEEDED_ADDRESSES.some((s) => s.id === addressId);
      const nextDeletedIds =
        isSeeded && !currentState.deletedIds.includes(addressId)
          ? [...currentState.deletedIds, addressId]
          : currentState.deletedIds;

      writeAddressStoreSnapshot({
        upserts: Array.from(nextById.values()),
        deletedIds: nextDeletedIds,
      });

      return true;
    },
    [targetUserId]
  );

  const setDefaultAddress = React.useCallback(
    async (addressId: string): Promise<boolean> => {
      if (IS_API_MODE) {
        try {
          await apiPatch(
            `/v1/account/addresses/${encodeURIComponent(addressId)}`,
            { isDefault: true },
            { realm: "customer" }
          );
          await fetchApiAddresses();
          return true;
        } catch {
          return false;
        }
      }

      const currentState = readAddressStoreSnapshot();
      const merged = mergeAddresses(currentState);
      const target = merged.find(
        (a) => a.id === addressId && a.userId === targetUserId
      );
      if (!target) return false;

      const nextById = new Map<string, Address>();
      for (const entry of currentState.upserts) {
        nextById.set(entry.id, entry);
      }

      for (const addr of merged.filter((a) => a.userId === targetUserId)) {
        const shouldBeDefault = addr.id === addressId;
        if (addr.isDefault !== shouldBeDefault) {
          nextById.set(addr.id, { ...addr, isDefault: shouldBeDefault });
        }
      }

      writeAddressStoreSnapshot({
        upserts: Array.from(nextById.values()),
        deletedIds: currentState.deletedIds,
      });

      return true;
    },
    [targetUserId]
  );

  return {
    addresses: effectiveAddresses,
    addAddress,
    updateAddress,
    deleteAddress,
    setDefaultAddress,
  };
}
