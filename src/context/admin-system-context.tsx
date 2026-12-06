"use client";

import * as React from "react";
import { AUDIT_LOGS, SHIPPING_METHODS, USERS } from "@/data/mock-db";
import { useIsHydrated } from "@/hooks/use-hydrated";
import { ROLE_PERMISSIONS } from "@/lib/commerce-rules";
import type {
  AuditLog,
  CarrierCode,
  ShippingMethod,
  StaffRole,
  UserProfile,
} from "@/types/commerce";

const ADMIN_SYSTEM_STORAGE_KEY = "shopmate_admin_system_v1";

export interface GeneralSettings {
  storeName: string;
  supportEmail: string;
  timezone: string;
  currency: "USD";
  announcementEnabled: boolean;
  announcementText: string;
}

export interface CheckoutSettings {
  defaultSimulatedPaymentMode: "auto_paid" | "manual" | "random";
  guestCheckoutEnabled: boolean;
  returnWindowDays: number;
  noTax: true;
  noPromos: true;
}

export interface SecuritySettings {
  minPasswordLength: number;
  staffMfaRequired: boolean;
  customerSessionDays: number;
  staffSessionHours: number;
  ccpaExportEnabled: boolean;
}

export interface StoreSettings {
  general: GeneralSettings;
  checkout: CheckoutSettings;
  shippingMethods: ShippingMethod[];
  security: SecuritySettings;
}

interface StoredAdminSystemState {
  staffUsers: UserProfile[];
  auditLogs: AuditLog[];
  storeSettings: StoreSettings;
}

const DEFAULT_STORE_SETTINGS: StoreSettings = {
  general: {
    storeName: "ShopMate Commerce",
    supportEmail: "support@shopmate.com",
    timezone: "America/New_York",
    currency: "USD",
    announcementEnabled: true,
    announcementText:
      "Free Express Upgrade on orders over $175 across all 50 US states.",
  },
  checkout: {
    defaultSimulatedPaymentMode: "auto_paid",
    guestCheckoutEnabled: true,
    returnWindowDays: 30,
    noTax: true,
    noPromos: true,
  },
  shippingMethods: SHIPPING_METHODS.map((m) => ({ ...m, isActive: true })),
  security: {
    minPasswordLength: 12,
    staffMfaRequired: true,
    customerSessionDays: 30,
    staffSessionHours: 8,
    ccpaExportEnabled: true,
  },
};

const SEEDED_STAFF: UserProfile[] = USERS.filter((u) => u.userType === "staff");
const SEEDED_AUDIT_LOGS: AuditLog[] = [...AUDIT_LOGS].sort((a, b) =>
  b.createdAt.localeCompare(a.createdAt)
);

const SEEDED_SYSTEM_STATE: StoredAdminSystemState = {
  staffUsers: SEEDED_STAFF,
  auditLogs: SEEDED_AUDIT_LOGS,
  storeSettings: DEFAULT_STORE_SETTINGS,
};

type Listener = () => void;
const listeners = new Set<Listener>();

let cachedRaw: string | null = null;
let cachedState: StoredAdminSystemState = SEEDED_SYSTEM_STATE;

function emitSystemChange() {
  for (const listener of listeners) {
    listener();
  }
}

function readSystemSnapshot(): StoredAdminSystemState {
  if (typeof window === "undefined") {
    return SEEDED_SYSTEM_STATE;
  }
  try {
    const raw = window.localStorage.getItem(ADMIN_SYSTEM_STORAGE_KEY);
    if (raw === cachedRaw) {
      return cachedState;
    }
    if (!raw) {
      cachedRaw = raw;
      cachedState = SEEDED_SYSTEM_STATE;
      return cachedState;
    }
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      cachedRaw = raw;
      cachedState = SEEDED_SYSTEM_STATE;
      return cachedState;
    }
    const obj = parsed as Partial<StoredAdminSystemState>;
    const nextState: StoredAdminSystemState = {
      staffUsers: Array.isArray(obj.staffUsers)
        ? obj.staffUsers
        : SEEDED_SYSTEM_STATE.staffUsers,
      auditLogs: Array.isArray(obj.auditLogs)
        ? [...obj.auditLogs].sort((a, b) =>
            b.createdAt.localeCompare(a.createdAt)
          )
        : SEEDED_SYSTEM_STATE.auditLogs,
      storeSettings: obj.storeSettings
        ? {
            general: {
              ...DEFAULT_STORE_SETTINGS.general,
              ...(obj.storeSettings.general ?? {}),
            },
            checkout: {
              ...DEFAULT_STORE_SETTINGS.checkout,
              ...(obj.storeSettings.checkout ?? {}),
              noTax: true,
              noPromos: true,
            },
            shippingMethods: Array.isArray(obj.storeSettings.shippingMethods)
              ? obj.storeSettings.shippingMethods
              : DEFAULT_STORE_SETTINGS.shippingMethods,
            security: {
              ...DEFAULT_STORE_SETTINGS.security,
              ...(obj.storeSettings.security ?? {}),
            },
          }
        : DEFAULT_STORE_SETTINGS,
    };
    cachedRaw = raw;
    cachedState = nextState;
    return cachedState;
  } catch {
    cachedRaw = null;
    cachedState = SEEDED_SYSTEM_STATE;
    return SEEDED_SYSTEM_STATE;
  }
}

function writeSystemSnapshot(nextState: StoredAdminSystemState) {
  if (typeof window === "undefined") {
    return;
  }
  try {
    const normalized: StoredAdminSystemState = {
      ...nextState,
      auditLogs: [...nextState.auditLogs].sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt)
      ),
    };
    const serialized = JSON.stringify(normalized);
    cachedRaw = serialized;
    cachedState = normalized;
    window.localStorage.setItem(ADMIN_SYSTEM_STORAGE_KEY, serialized);
    emitSystemChange();
  } catch {
    // Ignore storage quota errors cleanly
  }
}

function subscribeToSystem(listener: Listener): () => void {
  listeners.add(listener);
  if (typeof window === "undefined") {
    return () => {
      listeners.delete(listener);
    };
  }
  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === ADMIN_SYSTEM_STORAGE_KEY) {
      listener();
    }
  };
  window.addEventListener("storage", handleStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", handleStorage);
  };
}

function getServerSystemSnapshot(): StoredAdminSystemState {
  return SEEDED_SYSTEM_STATE;
}

export interface ActorMeta {
  actorId?: string;
  actorName: string;
  actorRole: StaffRole | "system";
}

export interface InviteStaffInput {
  firstName: string;
  lastName: string;
  email: string;
  role: StaffRole;
  actorName: string;
  actorRole: StaffRole;
  actorId?: string;
}

export interface RecordAuditLogInput {
  actorId?: string;
  actorName: string;
  actorRole: StaffRole | "system";
  action: string;
  resourceType: string;
  resourceId: string;
  summary: string;
  metadata?: Record<string, string | number | boolean>;
}

export interface ShippingMethodInput {
  carrier: CarrierCode;
  name: string;
  estimatedDays: string;
  priceCents: number;
  description?: string;
  isActive?: boolean;
}

export type SystemResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string };

export type SystemActionResult =
  | { ok: true }
  | { ok: false; error: string };

export interface AdminSystemContextValue {
  staffUsers: UserProfile[];
  auditLogs: AuditLog[];
  storeSettings: StoreSettings;
  inviteStaff: (input: InviteStaffInput) => SystemResult<UserProfile>;
  updateStaffRole: (
    staffId: string,
    role: StaffRole,
    actor: ActorMeta
  ) => SystemResult<UserProfile>;
  toggleStaffStatus: (
    staffId: string,
    status: "active" | "suspended",
    actor: ActorMeta
  ) => SystemResult<UserProfile>;
  resetStaffMfa: (
    staffId: string,
    actor: ActorMeta
  ) => SystemResult<UserProfile>;
  recordAuditLog: (input: RecordAuditLogInput) => AuditLog;
  updateGeneralSettings: (
    general: GeneralSettings,
    actor: ActorMeta
  ) => SystemResult<StoreSettings>;
  updateCheckoutSettings: (
    checkout: Omit<CheckoutSettings, "noTax" | "noPromos">,
    actor: ActorMeta
  ) => SystemResult<StoreSettings>;
  updateSecuritySettings: (
    security: SecuritySettings,
    actor: ActorMeta
  ) => SystemResult<StoreSettings>;
  createShippingMethod: (
    input: ShippingMethodInput,
    actor: ActorMeta
  ) => SystemResult<ShippingMethod>;
  updateShippingMethod: (
    id: string,
    input: ShippingMethodInput,
    actor: ActorMeta
  ) => SystemResult<ShippingMethod>;
  toggleShippingMethod: (
    id: string,
    actor: ActorMeta
  ) => SystemResult<ShippingMethod>;
  deleteShippingMethod: (
    id: string,
    actor: ActorMeta
  ) => SystemActionResult;
}

const AdminSystemContext = React.createContext<AdminSystemContextValue | null>(
  null
);

function buildAuditEntry(input: RecordAuditLogInput): AuditLog {
  return {
    id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    actorId: input.actorId ?? "staff-01",
    actorName: input.actorName,
    actorRole: input.actorRole,
    action: input.action,
    entityType: input.resourceType,
    entityId: input.resourceId,
    summary: input.summary,
    metadata: input.metadata,
    createdAt: new Date().toISOString(),
  };
}

function countOtherActiveSuperAdmins(
  staffList: UserProfile[],
  excludeStaffId: string
): number {
  return staffList.filter(
    (u) =>
      u.id !== excludeStaffId &&
      u.staffRole === "super_admin" &&
      u.status === "active"
  ).length;
}

export function AdminSystemProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const storedState = React.useSyncExternalStore(
    subscribeToSystem,
    readSystemSnapshot,
    getServerSystemSnapshot
  );

  const recordAuditLog = React.useCallback(
    (input: RecordAuditLogInput): AuditLog => {
      const current = readSystemSnapshot();
      const entry = buildAuditEntry(input);
      writeSystemSnapshot({
        ...current,
        auditLogs: [entry, ...current.auditLogs],
      });
      return entry;
    },
    []
  );

  const inviteStaff = React.useCallback(
    (input: InviteStaffInput): SystemResult<UserProfile> => {
      const firstName = input.firstName.trim();
      const lastName = input.lastName.trim();
      const email = input.email.trim().toLowerCase();

      if (!firstName || !lastName) {
        return { ok: false, error: "First and last name are required." };
      }
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return { ok: false, error: "Enter a valid staff email address." };
      }

      const current = readSystemSnapshot();
      if (
        current.staffUsers.some((u) => u.email.toLowerCase() === email) ||
        USERS.some((u) => u.email.toLowerCase() === email)
      ) {
        return {
          ok: false,
          error: `An account with email "${email}" already exists.`,
        };
      }

      const nowIso = new Date().toISOString();
      const newStaff: UserProfile = {
        id: `staff-${Date.now().toString(36)}`,
        email,
        fullName: `${firstName} ${lastName}`,
        userType: "staff",
        status: "invited",
        staffRole: input.role,
        permissions: ROLE_PERMISSIONS[input.role],
        mfaEnabled: false,
        createdAt: nowIso,
      };

      const logEntry = buildAuditEntry({
        actorId: input.actorId,
        actorName: input.actorName,
        actorRole: input.actorRole,
        action: "user.invite",
        resourceType: "staff",
        resourceId: newStaff.id,
        summary: `Invited ${newStaff.fullName} (${email}) as ${input.role} with TOTP MFA setup enforced`,
        metadata: { role: input.role, mfaRequired: true },
      });

      writeSystemSnapshot({
        ...current,
        staffUsers: [newStaff, ...current.staffUsers],
        auditLogs: [logEntry, ...current.auditLogs],
      });

      return { ok: true, data: newStaff };
    },
    []
  );

  const updateStaffRole = React.useCallback(
    (
      staffId: string,
      role: StaffRole,
      actor: ActorMeta
    ): SystemResult<UserProfile> => {
      const current = readSystemSnapshot();
      const target = current.staffUsers.find((u) => u.id === staffId);
      if (!target) {
        return { ok: false, error: "Staff account not found." };
      }

      if (
        target.staffRole === "super_admin" &&
        target.status === "active" &&
        role !== "super_admin" &&
        countOtherActiveSuperAdmins(current.staffUsers, staffId) === 0
      ) {
        return {
          ok: false,
          error:
            "Cannot demote the final active Super Admin account. Assign another Super Admin first.",
        };
      }

      const prevRole = target.staffRole ?? "support";
      const updated: UserProfile = {
        ...target,
        staffRole: role,
        permissions: ROLE_PERMISSIONS[role],
      };

      const logEntry = buildAuditEntry({
        ...actor,
        action: "user.role_update",
        resourceType: "staff",
        resourceId: target.id,
        summary: `Updated role for ${target.fullName} from ${prevRole} to ${role}`,
        metadata: { previousRole: prevRole, newRole: role },
      });

      writeSystemSnapshot({
        ...current,
        staffUsers: current.staffUsers.map((u) =>
          u.id === staffId ? updated : u
        ),
        auditLogs: [logEntry, ...current.auditLogs],
      });

      return { ok: true, data: updated };
    },
    []
  );

  const toggleStaffStatus = React.useCallback(
    (
      staffId: string,
      status: "active" | "suspended",
      actor: ActorMeta
    ): SystemResult<UserProfile> => {
      const current = readSystemSnapshot();
      const target = current.staffUsers.find((u) => u.id === staffId);
      if (!target) {
        return { ok: false, error: "Staff account not found." };
      }

      if (
        status === "suspended" &&
        target.staffRole === "super_admin" &&
        target.status === "active" &&
        countOtherActiveSuperAdmins(current.staffUsers, staffId) === 0
      ) {
        return {
          ok: false,
          error:
            "Cannot suspend the final active Super Admin account.",
        };
      }

      const prevStatus = target.status;
      const updated: UserProfile = { ...target, status };

      const logEntry = buildAuditEntry({
        ...actor,
        action: status === "suspended" ? "user.suspend" : "user.reactivate",
        resourceType: "staff",
        resourceId: target.id,
        summary: `${status === "suspended" ? "Suspended" : "Activated"} staff account ${target.fullName}`,
        metadata: { previousStatus: prevStatus, newStatus: status },
      });

      writeSystemSnapshot({
        ...current,
        staffUsers: current.staffUsers.map((u) =>
          u.id === staffId ? updated : u
        ),
        auditLogs: [logEntry, ...current.auditLogs],
      });

      return { ok: true, data: updated };
    },
    []
  );

  const resetStaffMfa = React.useCallback(
    (staffId: string, actor: ActorMeta): SystemResult<UserProfile> => {
      const current = readSystemSnapshot();
      const target = current.staffUsers.find((u) => u.id === staffId);
      if (!target) {
        return { ok: false, error: "Staff account not found." };
      }

      const updated: UserProfile = { ...target, mfaEnabled: false };

      const logEntry = buildAuditEntry({
        ...actor,
        action: "user.mfa_reset",
        resourceType: "staff",
        resourceId: target.id,
        summary: `Reset TOTP MFA authenticator for ${target.fullName} — setup required on next sign-in`,
        metadata: { mfaEnabled: false },
      });

      writeSystemSnapshot({
        ...current,
        staffUsers: current.staffUsers.map((u) =>
          u.id === staffId ? updated : u
        ),
        auditLogs: [logEntry, ...current.auditLogs],
      });

      return { ok: true, data: updated };
    },
    []
  );

  const updateGeneralSettings = React.useCallback(
    (
      general: GeneralSettings,
      actor: ActorMeta
    ): SystemResult<StoreSettings> => {
      if (!general.storeName.trim() || !general.supportEmail.trim()) {
        return {
          ok: false,
          error: "Store name and support email are required.",
        };
      }

      const current = readSystemSnapshot();
      const nextSettings: StoreSettings = {
        ...current.storeSettings,
        general: {
          ...general,
          storeName: general.storeName.trim(),
          supportEmail: general.supportEmail.trim(),
          currency: "USD",
        },
      };

      const logEntry = buildAuditEntry({
        ...actor,
        action: "settings.general_update",
        resourceType: "settings",
        resourceId: "general",
        summary: `Updated general store settings (${nextSettings.general.storeName}, ${nextSettings.general.timezone})`,
        metadata: {
          timezone: nextSettings.general.timezone,
          announcementEnabled: nextSettings.general.announcementEnabled,
        },
      });

      writeSystemSnapshot({
        ...current,
        storeSettings: nextSettings,
        auditLogs: [logEntry, ...current.auditLogs],
      });

      return { ok: true, data: nextSettings };
    },
    []
  );

  const updateCheckoutSettings = React.useCallback(
    (
      checkout: Omit<CheckoutSettings, "noTax" | "noPromos">,
      actor: ActorMeta
    ): SystemResult<StoreSettings> => {
      const days = Math.trunc(checkout.returnWindowDays);
      if (Number.isNaN(days) || days < 1 || days > 90) {
        return {
          ok: false,
          error: "Return eligibility window must be between 1 and 90 days.",
        };
      }

      const current = readSystemSnapshot();
      const nextSettings: StoreSettings = {
        ...current.storeSettings,
        checkout: {
          ...checkout,
          returnWindowDays: days,
          noTax: true,
          noPromos: true,
        },
      };

      const logEntry = buildAuditEntry({
        ...actor,
        action: "settings.checkout_update",
        resourceType: "settings",
        resourceId: "checkout",
        summary: `Updated checkout & returns policy (payment mode: ${checkout.defaultSimulatedPaymentMode}, return window: ${days}d)`,
        metadata: {
          defaultSimulatedPaymentMode: checkout.defaultSimulatedPaymentMode,
          guestCheckoutEnabled: checkout.guestCheckoutEnabled,
          returnWindowDays: days,
        },
      });

      writeSystemSnapshot({
        ...current,
        storeSettings: nextSettings,
        auditLogs: [logEntry, ...current.auditLogs],
      });

      return { ok: true, data: nextSettings };
    },
    []
  );

  const updateSecuritySettings = React.useCallback(
    (
      security: SecuritySettings,
      actor: ActorMeta
    ): SystemResult<StoreSettings> => {
      const current = readSystemSnapshot();
      const nextSettings: StoreSettings = {
        ...current.storeSettings,
        security: {
          ...security,
          minPasswordLength: Math.max(12, Math.trunc(security.minPasswordLength)),
        },
      };

      const logEntry = buildAuditEntry({
        ...actor,
        action: "settings.security_update",
        resourceType: "settings",
        resourceId: "security",
        summary: `Updated security & CCPA controls (Staff MFA: ${security.staffMfaRequired}, CCPA export: ${security.ccpaExportEnabled})`,
        metadata: {
          staffMfaRequired: security.staffMfaRequired,
          ccpaExportEnabled: security.ccpaExportEnabled,
        },
      });

      writeSystemSnapshot({
        ...current,
        storeSettings: nextSettings,
        auditLogs: [logEntry, ...current.auditLogs],
      });

      return { ok: true, data: nextSettings };
    },
    []
  );

  const createShippingMethod = React.useCallback(
    (
      input: ShippingMethodInput,
      actor: ActorMeta
    ): SystemResult<ShippingMethod> => {
      if (!input.name.trim() || !input.estimatedDays.trim()) {
        return {
          ok: false,
          error: "Service name and estimated delivery window are required.",
        };
      }
      const priceCents = Math.max(0, Math.round(input.priceCents));
      const current = readSystemSnapshot();

      const newMethod: ShippingMethod = {
        id: `ship-${Date.now().toString(36)}`,
        carrier: input.carrier,
        name: input.name.trim(),
        estimatedDays: input.estimatedDays.trim(),
        priceCents,
        description: input.description?.trim() || undefined,
        isActive: input.isActive ?? true,
      };

      const logEntry = buildAuditEntry({
        ...actor,
        action: "settings.shipping_create",
        resourceType: "settings",
        resourceId: newMethod.id,
        summary: `Created shipping method ${newMethod.carrier} ${newMethod.name} (${priceCents}¢)`,
        metadata: { carrier: newMethod.carrier, priceCents },
      });

      writeSystemSnapshot({
        ...current,
        storeSettings: {
          ...current.storeSettings,
          shippingMethods: [...current.storeSettings.shippingMethods, newMethod],
        },
        auditLogs: [logEntry, ...current.auditLogs],
      });

      return { ok: true, data: newMethod };
    },
    []
  );

  const updateShippingMethod = React.useCallback(
    (
      id: string,
      input: ShippingMethodInput,
      actor: ActorMeta
    ): SystemResult<ShippingMethod> => {
      if (!input.name.trim() || !input.estimatedDays.trim()) {
        return {
          ok: false,
          error: "Service name and estimated delivery window are required.",
        };
      }
      const current = readSystemSnapshot();
      const target = current.storeSettings.shippingMethods.find(
        (m) => m.id === id
      );
      if (!target) {
        return { ok: false, error: "Shipping method not found." };
      }

      const priceCents = Math.max(0, Math.round(input.priceCents));
      const updated: ShippingMethod = {
        ...target,
        carrier: input.carrier,
        name: input.name.trim(),
        estimatedDays: input.estimatedDays.trim(),
        priceCents,
        description: input.description?.trim() || undefined,
        isActive: input.isActive ?? target.isActive ?? true,
      };

      const logEntry = buildAuditEntry({
        ...actor,
        action: "settings.shipping_update",
        resourceType: "settings",
        resourceId: id,
        summary: `Updated shipping method ${updated.carrier} ${updated.name} (${priceCents}¢)`,
        metadata: { carrier: updated.carrier, priceCents },
      });

      writeSystemSnapshot({
        ...current,
        storeSettings: {
          ...current.storeSettings,
          shippingMethods: current.storeSettings.shippingMethods.map((m) =>
            m.id === id ? updated : m
          ),
        },
        auditLogs: [logEntry, ...current.auditLogs],
      });

      return { ok: true, data: updated };
    },
    []
  );

  const toggleShippingMethod = React.useCallback(
    (id: string, actor: ActorMeta): SystemResult<ShippingMethod> => {
      const current = readSystemSnapshot();
      const target = current.storeSettings.shippingMethods.find(
        (m) => m.id === id
      );
      if (!target) {
        return { ok: false, error: "Shipping method not found." };
      }

      const nextActive = !(target.isActive ?? true);
      const updated: ShippingMethod = { ...target, isActive: nextActive };

      const logEntry = buildAuditEntry({
        ...actor,
        action: "settings.shipping_toggle",
        resourceType: "settings",
        resourceId: id,
        summary: `${nextActive ? "Enabled" : "Disabled"} shipping method ${target.carrier} ${target.name}`,
        metadata: { isActive: nextActive },
      });

      writeSystemSnapshot({
        ...current,
        storeSettings: {
          ...current.storeSettings,
          shippingMethods: current.storeSettings.shippingMethods.map((m) =>
            m.id === id ? updated : m
          ),
        },
        auditLogs: [logEntry, ...current.auditLogs],
      });

      return { ok: true, data: updated };
    },
    []
  );

  const deleteShippingMethod = React.useCallback(
    (id: string, actor: ActorMeta): SystemActionResult => {
      const current = readSystemSnapshot();
      if (current.storeSettings.shippingMethods.length <= 1) {
        return {
          ok: false,
          error: "At least one shipping method must remain active.",
        };
      }
      const target = current.storeSettings.shippingMethods.find(
        (m) => m.id === id
      );
      if (!target) {
        return { ok: false, error: "Shipping method not found." };
      }

      const logEntry = buildAuditEntry({
        ...actor,
        action: "settings.shipping_delete",
        resourceType: "settings",
        resourceId: id,
        summary: `Removed shipping method ${target.carrier} ${target.name}`,
      });

      writeSystemSnapshot({
        ...current,
        storeSettings: {
          ...current.storeSettings,
          shippingMethods: current.storeSettings.shippingMethods.filter(
            (m) => m.id !== id
          ),
        },
        auditLogs: [logEntry, ...current.auditLogs],
      });

      return { ok: true };
    },
    []
  );

  const value = React.useMemo<AdminSystemContextValue>(
    () => ({
      staffUsers: storedState.staffUsers,
      auditLogs: storedState.auditLogs,
      storeSettings: storedState.storeSettings,
      inviteStaff,
      updateStaffRole,
      toggleStaffStatus,
      resetStaffMfa,
      recordAuditLog,
      updateGeneralSettings,
      updateCheckoutSettings,
      updateSecuritySettings,
      createShippingMethod,
      updateShippingMethod,
      toggleShippingMethod,
      deleteShippingMethod,
    }),
    [
      storedState,
      inviteStaff,
      updateStaffRole,
      toggleStaffStatus,
      resetStaffMfa,
      recordAuditLog,
      updateGeneralSettings,
      updateCheckoutSettings,
      updateSecuritySettings,
      createShippingMethod,
      updateShippingMethod,
      toggleShippingMethod,
      deleteShippingMethod,
    ]
  );

  return (
    <AdminSystemContext.Provider value={value}>
      {children}
    </AdminSystemContext.Provider>
  );
}

export function useAdminSystem(): AdminSystemContextValue {
  const ctx = React.useContext(AdminSystemContext);
  if (!ctx) {
    throw new Error("useAdminSystem must be used within an AdminSystemProvider");
  }
  const isHydrated = useIsHydrated();

  return React.useMemo<AdminSystemContextValue>(() => {
    if (isHydrated) {
      return ctx;
    }
    return {
      ...ctx,
      staffUsers: SEEDED_SYSTEM_STATE.staffUsers,
      auditLogs: SEEDED_SYSTEM_STATE.auditLogs,
      storeSettings: SEEDED_SYSTEM_STATE.storeSettings,
    };
  }, [ctx, isHydrated]);
}
