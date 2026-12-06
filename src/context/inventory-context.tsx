"use client";

import * as React from "react";
import { setLiveVariantStock } from "@/context/cart-context";
import {
  INVENTORY_LEVELS,
  INVENTORY_MOVEMENTS,
  WAREHOUSES,
} from "@/data/mock-db";
import { useIsHydrated } from "@/hooks/use-hydrated";
import {
  apiDelete,
  apiGet,
  apiPatch,
  apiPost,
  getErrorMessage,
  IS_API_MODE,
} from "@/lib/api-client";
import type {
  InventoryLevel,
  InventoryMovement,
  Warehouse,
} from "@/types/commerce";

const INVENTORY_STORAGE_KEY = "shopmate_inventory_v1";

interface StoredInventoryState {
  warehouses: Warehouse[];
  inventoryLevels: InventoryLevel[];
  movements: InventoryMovement[];
}

const SEEDED_MOVEMENTS_SORTED: InventoryMovement[] = [
  ...INVENTORY_MOVEMENTS,
].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

const SEEDED_INVENTORY_STATE: StoredInventoryState = {
  warehouses: [...WAREHOUSES],
  inventoryLevels: [...INVENTORY_LEVELS],
  movements: SEEDED_MOVEMENTS_SORTED,
};

type Listener = () => void;
const listeners = new Set<Listener>();

let cachedRaw: string | null = null;
let cachedState: StoredInventoryState = SEEDED_INVENTORY_STATE;

function emitInventoryChange() {
  for (const listener of listeners) {
    listener();
  }
}

function readInventorySnapshot(): StoredInventoryState {
  if (typeof window === "undefined") {
    return SEEDED_INVENTORY_STATE;
  }
  try {
    const raw = window.localStorage.getItem(INVENTORY_STORAGE_KEY);
    if (raw === cachedRaw) {
      return cachedState;
    }
    if (!raw) {
      cachedRaw = raw;
      cachedState = SEEDED_INVENTORY_STATE;
      return cachedState;
    }
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      cachedRaw = raw;
      cachedState = SEEDED_INVENTORY_STATE;
      return cachedState;
    }
    const obj = parsed as Partial<StoredInventoryState>;
    const nextState: StoredInventoryState = {
      warehouses: Array.isArray(obj.warehouses)
        ? obj.warehouses
        : SEEDED_INVENTORY_STATE.warehouses,
      inventoryLevels: Array.isArray(obj.inventoryLevels)
        ? obj.inventoryLevels
        : SEEDED_INVENTORY_STATE.inventoryLevels,
      movements: Array.isArray(obj.movements)
        ? [...obj.movements].sort((a, b) =>
            b.createdAt.localeCompare(a.createdAt)
          )
        : SEEDED_INVENTORY_STATE.movements,
    };
    cachedRaw = raw;
    cachedState = nextState;
    return cachedState;
  } catch {
    cachedRaw = null;
    cachedState = SEEDED_INVENTORY_STATE;
    return SEEDED_INVENTORY_STATE;
  }
}

function writeInventorySnapshot(nextState: StoredInventoryState) {
  if (typeof window === "undefined") {
    return;
  }
  try {
    const sortedMovements = [...nextState.movements].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
    const normalized: StoredInventoryState = {
      ...nextState,
      movements: sortedMovements,
    };
    const serialized = JSON.stringify(normalized);
    cachedRaw = serialized;
    cachedState = normalized;
    window.localStorage.setItem(INVENTORY_STORAGE_KEY, serialized);
    emitInventoryChange();
  } catch {
    // Ignore storage quota errors cleanly
  }
}

function subscribeToInventory(listener: Listener): () => void {
  listeners.add(listener);
  if (typeof window === "undefined") {
    return () => {
      listeners.delete(listener);
    };
  }
  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === INVENTORY_STORAGE_KEY) {
      listener();
    }
  };
  window.addEventListener("storage", handleStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", handleStorage);
  };
}

function getServerInventorySnapshot(): StoredInventoryState {
  return SEEDED_INVENTORY_STATE;
}

export interface AdjustStockInput {
  variantId: string;
  warehouseId: string;
  type: "restock" | "adjust" | "return_restock";
  quantityDelta: number;
  reason: string;
  actorName: string;
  actorId?: string;
}

export interface UpdateReorderPointInput {
  variantId: string;
  warehouseId: string;
  reorderPoint: number;
}

export interface TransferStockInput {
  variantId: string;
  fromWarehouseId: string;
  toWarehouseId: string;
  quantity: number;
  reason: string;
  actorName: string;
  actorId?: string;
}

export interface WarehouseInput {
  code: string;
  name: string;
  city: string;
  state: string;
  isPrimary: boolean;
}

export interface OrderInventoryTransitionInput {
  action: "commit" | "release";
  orderNumber: string;
  items: { variantId: string; quantity: number }[];
  actorName: string;
  actorId?: string;
}

export type InventoryResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string };

export type InventoryActionResult =
  | { ok: true }
  | { ok: false; error: string };

export interface InventoryContextValue {
  warehouses: Warehouse[];
  inventoryLevels: InventoryLevel[];
  movements: InventoryMovement[];
  adjustStock: (
    input: AdjustStockInput
  ) => Promise<InventoryResult<InventoryLevel>>;
  updateReorderPoint: (
    input: UpdateReorderPointInput
  ) => Promise<InventoryResult<InventoryLevel>>;
  transferStock: (input: TransferStockInput) => Promise<InventoryActionResult>;
  createWarehouse: (
    input: WarehouseInput
  ) => Promise<InventoryResult<Warehouse>>;
  updateWarehouse: (
    id: string,
    input: WarehouseInput
  ) => Promise<InventoryResult<Warehouse>>;
  deleteWarehouse: (id: string) => Promise<InventoryActionResult>;
  recordOrderInventoryTransition: (
    input: OrderInventoryTransitionInput
  ) => void;
  reloadInventory: () => Promise<void>;
}

const InventoryContext = React.createContext<InventoryContextValue | null>(
  null
);

export function InventoryProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const storedState = React.useSyncExternalStore(
    subscribeToInventory,
    readInventorySnapshot,
    getServerInventorySnapshot
  );

  const [apiState, setApiState] = React.useState<StoredInventoryState>(
    SEEDED_INVENTORY_STATE
  );

  const reloadInventory = React.useCallback(async () => {
    if (!IS_API_MODE) return;
    if (
      typeof window !== "undefined" &&
      !window.location.pathname.startsWith("/admin")
    ) {
      return;
    }
    try {
      const [warehouses, levels, movements] = await Promise.all([
        apiGet<Warehouse[]>("/v1/admin/warehouses", { realm: "admin" }),
        apiGet<InventoryLevel[]>("/v1/admin/inventory", { realm: "admin" }),
        apiGet<InventoryMovement[]>("/v1/admin/inventory/movements", {
          realm: "admin",
        }),
      ]);
      const byVariant = new Map<string, number>();
      for (const lvl of levels) {
        const prev = byVariant.get(lvl.variantId) ?? 0;
        byVariant.set(
          lvl.variantId,
          prev + Math.max(0, lvl.onHand - lvl.reserved)
        );
      }
      for (const [variantId, totalAvail] of byVariant) {
        setLiveVariantStock(variantId, totalAvail);
      }
      setApiState({
        warehouses,
        inventoryLevels: levels,
        movements: [...movements].sort((a, b) =>
          b.createdAt.localeCompare(a.createdAt)
        ),
      });
    } catch {
      // Unauthenticated or analyst/restricted state keeps clean initial state
    }
  }, []);

  React.useEffect(() => {
    if (!IS_API_MODE) return;
    const timer = window.setTimeout(() => {
      void reloadInventory();
    }, 0);
    const handleAuthChanged = () => {
      void reloadInventory();
    };
    window.addEventListener("shopmate:auth-changed", handleAuthChanged);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("shopmate:auth-changed", handleAuthChanged);
    };
  }, [reloadInventory]);

  const activeState = IS_API_MODE ? apiState : storedState;

  const adjustStock = React.useCallback(
    async (
      input: AdjustStockInput
    ): Promise<InventoryResult<InventoryLevel>> => {
      const delta = Math.trunc(input.quantityDelta);
      const reason = input.reason.trim();
      if (!input.variantId || !input.warehouseId) {
        return { ok: false, error: "Select both a SKU and a warehouse." };
      }
      if (!delta || Number.isNaN(delta)) {
        return { ok: false, error: "Adjustment quantity must be non-zero." };
      }
      if (!reason) {
        return {
          ok: false,
          error: "Enter a reason for this stock adjustment.",
        };
      }

      if (IS_API_MODE) {
        try {
          const updated = await apiPost<InventoryLevel>(
            "/v1/admin/inventory/adjust",
            {
              variantId: input.variantId,
              warehouseId: input.warehouseId,
              quantityDelta: delta,
              movementType: input.type === "restock" ? "restock" : "adjust",
              reason,
            },
            { realm: "admin" }
          );
          await reloadInventory();
          return { ok: true, data: updated };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to adjust stock."),
          };
        }
      }

      const current = readInventorySnapshot();
      const warehouseExists = current.warehouses.some(
        (w) => w.id === input.warehouseId
      );
      if (!warehouseExists) {
        return { ok: false, error: "Selected warehouse was not found." };
      }

      const existingIdx = current.inventoryLevels.findIndex(
        (lvl) =>
          lvl.variantId === input.variantId &&
          lvl.warehouseId === input.warehouseId
      );
      const existing = existingIdx >= 0 ? current.inventoryLevels[existingIdx] : null;
      const currentOnHand = existing?.onHand ?? 0;
      const currentReserved = existing?.reserved ?? 0;
      const nextOnHand = currentOnHand + delta;

      if (nextOnHand < 0) {
        return {
          ok: false,
          error: `Stock On Hand cannot drop below 0 (requested ${nextOnHand}).`,
        };
      }
      if (nextOnHand < currentReserved) {
        return {
          ok: false,
          error: `Cannot reduce On Hand (${nextOnHand}) below Reserved (${currentReserved}) units.`,
        };
      }

      const nowIso = new Date().toISOString();
      const updatedLevel: InventoryLevel = existing
        ? {
            ...existing,
            onHand: nextOnHand,
            updatedAt: nowIso,
          }
        : {
            id: `inv-${input.variantId}-${input.warehouseId}-${Date.now().toString(36)}`,
            variantId: input.variantId,
            warehouseId: input.warehouseId,
            onHand: nextOnHand,
            reserved: 0,
            reorderPoint: 10,
            updatedAt: nowIso,
          };

      const nextLevels =
        existingIdx >= 0
          ? current.inventoryLevels.map((lvl, idx) =>
              idx === existingIdx ? updatedLevel : lvl
            )
          : [updatedLevel, ...current.inventoryLevels];

      const movement: InventoryMovement = {
        id: `mov-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        variantId: input.variantId,
        warehouseId: input.warehouseId,
        type: input.type,
        quantityDelta: delta,
        reason,
        actorId: input.actorId,
        actorName: input.actorName.trim() || "Staff Operator",
        createdAt: nowIso,
      };

      writeInventorySnapshot({
        ...current,
        inventoryLevels: nextLevels,
        movements: [movement, ...current.movements],
      });

      return { ok: true, data: updatedLevel };
    },
    [reloadInventory]
  );

  const updateReorderPoint = React.useCallback(
    async (
      input: UpdateReorderPointInput
    ): Promise<InventoryResult<InventoryLevel>> => {
      const cleanPoint = Math.trunc(input.reorderPoint);
      if (Number.isNaN(cleanPoint) || cleanPoint < 0) {
        return {
          ok: false,
          error: "Reorder point must be 0 or greater.",
        };
      }

      if (IS_API_MODE) {
        try {
          const updated = await apiPatch<InventoryLevel>(
            "/v1/admin/inventory/reorder-point",
            {
              variantId: input.variantId,
              warehouseId: input.warehouseId,
              reorderPoint: cleanPoint,
            },
            { realm: "admin" }
          );
          await reloadInventory();
          return { ok: true, data: updated };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to update reorder point."),
          };
        }
      }

      const current = readInventorySnapshot();
      const idx = current.inventoryLevels.findIndex(
        (lvl) =>
          lvl.variantId === input.variantId &&
          lvl.warehouseId === input.warehouseId
      );
      if (idx < 0) {
        return { ok: false, error: "Inventory level record not found." };
      }

      const updated: InventoryLevel = {
        ...current.inventoryLevels[idx],
        reorderPoint: cleanPoint,
        updatedAt: new Date().toISOString(),
      };

      writeInventorySnapshot({
        ...current,
        inventoryLevels: current.inventoryLevels.map((lvl, i) =>
          i === idx ? updated : lvl
        ),
      });

      return { ok: true, data: updated };
    },
    [reloadInventory]
  );

  const transferStock = React.useCallback(
    async (input: TransferStockInput): Promise<InventoryActionResult> => {
      const qty = Math.trunc(input.quantity);
      const reason = input.reason.trim();

      if (!input.variantId || !input.fromWarehouseId || !input.toWarehouseId) {
        return {
          ok: false,
          error: "Select a SKU, source warehouse, and destination warehouse.",
        };
      }
      if (input.fromWarehouseId === input.toWarehouseId) {
        return {
          ok: false,
          error: "Source and destination warehouses must be different.",
        };
      }
      if (!qty || Number.isNaN(qty) || qty <= 0) {
        return {
          ok: false,
          error: "Transfer quantity must be at least 1 unit.",
        };
      }
      if (!reason) {
        return {
          ok: false,
          error: "Enter a transfer reason or reference note.",
        };
      }

      if (IS_API_MODE) {
        try {
          await apiPost(
            "/v1/admin/inventory/transfer",
            {
              variantId: input.variantId,
              fromWarehouseId: input.fromWarehouseId,
              toWarehouseId: input.toWarehouseId,
              quantity: qty,
              reason,
            },
            { realm: "admin" }
          );
          await reloadInventory();
          return { ok: true };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to transfer stock."),
          };
        }
      }

      const current = readInventorySnapshot();
      const fromIdx = current.inventoryLevels.findIndex(
        (lvl) =>
          lvl.variantId === input.variantId &&
          lvl.warehouseId === input.fromWarehouseId
      );
      if (fromIdx < 0) {
        return {
          ok: false,
          error: "This SKU has no stock record at the source warehouse.",
        };
      }

      const fromLevel = current.inventoryLevels[fromIdx];
      const available = Math.max(0, fromLevel.onHand - fromLevel.reserved);
      if (qty > available) {
        return {
          ok: false,
          error: `Transfer quantity (${qty}) exceeds available stock (${available}) at source warehouse.`,
        };
      }

      const toIdx = current.inventoryLevels.findIndex(
        (lvl) =>
          lvl.variantId === input.variantId &&
          lvl.warehouseId === input.toWarehouseId
      );

      const nowIso = new Date().toISOString();
      const refCode = `TRF-${Date.now().toString().slice(-5)}`;

      const updatedFrom: InventoryLevel = {
        ...fromLevel,
        onHand: fromLevel.onHand - qty,
        updatedAt: nowIso,
      };

      const nextLevels = current.inventoryLevels.map((lvl, idx) =>
        idx === fromIdx ? updatedFrom : lvl
      );

      if (toIdx >= 0) {
        const toLevel = nextLevels[toIdx];
        nextLevels[toIdx] = {
          ...toLevel,
          onHand: toLevel.onHand + qty,
          updatedAt: nowIso,
        };
      } else {
        nextLevels.push({
          id: `inv-${input.variantId}-${input.toWarehouseId}-${Date.now().toString(36)}`,
          variantId: input.variantId,
          warehouseId: input.toWarehouseId,
          onHand: qty,
          reserved: 0,
          reorderPoint: 8,
          updatedAt: nowIso,
        });
      }

      const actorName = input.actorName.trim() || "Staff Operator";
      const outMovement: InventoryMovement = {
        id: `mov-out-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        variantId: input.variantId,
        warehouseId: input.fromWarehouseId,
        type: "transfer_out",
        quantityDelta: -qty,
        reason,
        referenceId: refCode,
        actorId: input.actorId,
        actorName,
        createdAt: nowIso,
      };

      const inMovement: InventoryMovement = {
        id: `mov-in-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        variantId: input.variantId,
        warehouseId: input.toWarehouseId,
        type: "transfer_in",
        quantityDelta: qty,
        reason,
        referenceId: refCode,
        actorId: input.actorId,
        actorName,
        createdAt: nowIso,
      };

      writeInventorySnapshot({
        ...current,
        inventoryLevels: nextLevels,
        movements: [inMovement, outMovement, ...current.movements],
      });

      return { ok: true };
    },
    [reloadInventory]
  );

  const createWarehouse = React.useCallback(
    async (input: WarehouseInput): Promise<InventoryResult<Warehouse>> => {
      const code = input.code.trim().toUpperCase();
      const name = input.name.trim();
      const city = input.city.trim();
      const state = input.state.trim().toUpperCase();

      if (!code || !name || !city || !state) {
        return {
          ok: false,
          error: "Warehouse code, name, city, and US state are required.",
        };
      }

      if (IS_API_MODE) {
        try {
          const created = await apiPost<Warehouse>(
            "/v1/admin/warehouses",
            {
              code,
              name,
              city,
              state,
              isPrimary: Boolean(input.isPrimary),
            },
            { realm: "admin" }
          );
          await reloadInventory();
          return { ok: true, data: created };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to create warehouse."),
          };
        }
      }

      const current = readInventorySnapshot();
      if (
        current.warehouses.some((w) => w.code.toUpperCase() === code)
      ) {
        return {
          ok: false,
          error: `Warehouse code "${code}" already exists.`,
        };
      }

      const newWarehouse: Warehouse = {
        id: `wh-${code.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${Date.now().toString(36)}`,
        code,
        name,
        city,
        state,
        isPrimary: Boolean(input.isPrimary),
      };

      writeInventorySnapshot({
        ...current,
        warehouses: [...current.warehouses, newWarehouse],
      });

      return { ok: true, data: newWarehouse };
    },
    [reloadInventory]
  );

  const updateWarehouse = React.useCallback(
    async (
      id: string,
      input: WarehouseInput
    ): Promise<InventoryResult<Warehouse>> => {
      const code = input.code.trim().toUpperCase();
      const name = input.name.trim();
      const city = input.city.trim();
      const state = input.state.trim().toUpperCase();

      if (!code || !name || !city || !state) {
        return {
          ok: false,
          error: "Warehouse code, name, city, and US state are required.",
        };
      }

      if (IS_API_MODE) {
        try {
          const updated = await apiPatch<Warehouse>(
            `/v1/admin/warehouses/${encodeURIComponent(id)}`,
            {
              code,
              name,
              city,
              state,
              isPrimary: Boolean(input.isPrimary),
            },
            { realm: "admin" }
          );
          await reloadInventory();
          return { ok: true, data: updated };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to update warehouse."),
          };
        }
      }

      const current = readInventorySnapshot();
      const target = current.warehouses.find((w) => w.id === id);
      if (!target) {
        return { ok: false, error: "Warehouse not found." };
      }

      if (
        current.warehouses.some(
          (w) => w.id !== id && w.code.toUpperCase() === code
        )
      ) {
        return {
          ok: false,
          error: `Warehouse code "${code}" is already used by another facility.`,
        };
      }

      if (
        target.isPrimary &&
        !input.isPrimary &&
        !current.warehouses.some((w) => w.id !== id && w.isPrimary)
      ) {
        return {
          ok: false,
          error:
            "At least one primary routing warehouse must remain active.",
        };
      }

      const updated: Warehouse = {
        ...target,
        code,
        name,
        city,
        state,
        isPrimary: Boolean(input.isPrimary),
      };

      writeInventorySnapshot({
        ...current,
        warehouses: current.warehouses.map((w) => (w.id === id ? updated : w)),
      });

      return { ok: true, data: updated };
    },
    [reloadInventory]
  );

  const deleteWarehouse = React.useCallback(
    async (id: string): Promise<InventoryActionResult> => {
      if (IS_API_MODE) {
        try {
          await apiDelete(`/v1/admin/warehouses/${encodeURIComponent(id)}`, {
            realm: "admin",
          });
          await reloadInventory();
          return { ok: true };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to delete warehouse."),
          };
        }
      }

      const current = readInventorySnapshot();
      const target = current.warehouses.find((w) => w.id === id);
      if (!target) {
        return { ok: false, error: "Warehouse not found." };
      }

      if (
        target.isPrimary &&
        !current.warehouses.some((w) => w.id !== id && w.isPrimary)
      ) {
        return {
          ok: false,
          error: "Cannot delete the sole primary US routing warehouse.",
        };
      }

      const levelsInWarehouse = current.inventoryLevels.filter(
        (lvl) => lvl.warehouseId === id
      );
      const hasStockOrReserved = levelsInWarehouse.some(
        (lvl) => lvl.onHand > 0 || lvl.reserved > 0
      );
      if (hasStockOrReserved) {
        return {
          ok: false,
          error:
            "Cannot delete warehouse while it still holds On Hand or Reserved stock. Transfer stock out first.",
        };
      }

      writeInventorySnapshot({
        ...current,
        warehouses: current.warehouses.filter((w) => w.id !== id),
        inventoryLevels: current.inventoryLevels.filter(
          (lvl) => lvl.warehouseId !== id
        ),
      });

      return { ok: true };
    },
    [reloadInventory]
  );

  const recordOrderInventoryTransition = React.useCallback(
    (input: OrderInventoryTransitionInput) => {
      if (IS_API_MODE) {
        void reloadInventory();
        return;
      }
      if (input.items.length === 0) return;
      const current = readInventorySnapshot();
      const nowIso = new Date().toISOString();
      const nextLevels = [...current.inventoryLevels];
      const newMovements: InventoryMovement[] = [];
      const primaryWhId =
        current.warehouses.find((w) => w.isPrimary)?.id ??
        current.warehouses[0]?.id ??
        "wh-ewr";

      for (const item of input.items) {
        const qty = Math.max(0, Math.trunc(item.quantity));
        if (qty <= 0) continue;

        let targetIdx = nextLevels.findIndex(
          (lvl) =>
            lvl.variantId === item.variantId &&
            (input.action === "commit" ? lvl.onHand > 0 : lvl.reserved > 0)
        );
        if (targetIdx < 0) {
          targetIdx = nextLevels.findIndex(
            (lvl) => lvl.variantId === item.variantId
          );
        }
        if (targetIdx < 0) continue;

        const level = nextLevels[targetIdx];
        if (input.action === "commit") {
          const commitQty = Math.min(level.onHand, qty);
          if (commitQty <= 0) continue;
          const nextOnHand = Math.max(0, level.onHand - commitQty);
          const nextReserved = Math.min(
            nextOnHand,
            Math.max(0, level.reserved - commitQty)
          );
          nextLevels[targetIdx] = {
            ...level,
            onHand: nextOnHand,
            reserved: nextReserved,
            updatedAt: nowIso,
          };
          newMovements.push({
            id: `mov-ord-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            variantId: item.variantId,
            warehouseId: level.warehouseId || primaryWhId,
            type: "commit",
            quantityDelta: -commitQty,
            reason: `Order ${input.orderNumber} moved to processing — stock committed`,
            referenceId: input.orderNumber,
            actorId: input.actorId,
            actorName: input.actorName,
            createdAt: nowIso,
          });
        } else {
          const releaseQty = Math.min(level.reserved, qty);
          const nextReserved = Math.max(0, level.reserved - releaseQty);
          nextLevels[targetIdx] = {
            ...level,
            reserved: nextReserved,
            updatedAt: nowIso,
          };
          newMovements.push({
            id: `mov-rel-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            variantId: item.variantId,
            warehouseId: level.warehouseId || primaryWhId,
            type: "release",
            quantityDelta: releaseQty > 0 ? releaseQty : qty,
            reason: `Order ${input.orderNumber} cancelled — reserved stock released`,
            referenceId: input.orderNumber,
            actorId: input.actorId,
            actorName: input.actorName,
            createdAt: nowIso,
          });
        }
      }

      if (newMovements.length > 0) {
        writeInventorySnapshot({
          ...current,
          inventoryLevels: nextLevels,
          movements: [...newMovements, ...current.movements],
        });
      }
    },
    [reloadInventory]
  );

  const value = React.useMemo<InventoryContextValue>(
    () => ({
      warehouses: activeState.warehouses,
      inventoryLevels: activeState.inventoryLevels,
      movements: activeState.movements,
      adjustStock,
      updateReorderPoint,
      transferStock,
      createWarehouse,
      updateWarehouse,
      deleteWarehouse,
      recordOrderInventoryTransition,
      reloadInventory,
    }),
    [
      activeState.warehouses,
      activeState.inventoryLevels,
      activeState.movements,
      adjustStock,
      updateReorderPoint,
      transferStock,
      createWarehouse,
      updateWarehouse,
      deleteWarehouse,
      recordOrderInventoryTransition,
      reloadInventory,
    ]
  );

  return (
    <InventoryContext.Provider value={value}>
      {children}
    </InventoryContext.Provider>
  );
}

export function useInventory(): InventoryContextValue {
  const ctx = React.useContext(InventoryContext);
  if (!ctx) {
    throw new Error("useInventory must be used within an InventoryProvider");
  }
  const isHydrated = useIsHydrated();

  return React.useMemo<InventoryContextValue>(() => {
    if (isHydrated) {
      return ctx;
    }
    return {
      ...ctx,
      warehouses: SEEDED_INVENTORY_STATE.warehouses,
      inventoryLevels: SEEDED_INVENTORY_STATE.inventoryLevels,
      movements: SEEDED_INVENTORY_STATE.movements,
    };
  }, [ctx, isHydrated]);
}
