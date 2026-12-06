"use client";

import * as React from "react";
import { useIsHydrated } from "@/hooks/use-hydrated";
import { apiGet, apiPatch, IS_API_MODE } from "@/lib/api-client";

const NOTIFICATION_PREFS_STORAGE_KEY = "shopmate_notification_prefs_v1";

export type NotificationCategoryKey =
  | "orderUpdates"
  | "shipmentTracking"
  | "returnUpdates"
  | "supportReplies"
  | "communityModeration";

export type NotificationChannel = "email" | "sms";

export interface ChannelPreference {
  email: boolean;
  sms: boolean;
}

export type NotificationPreferences = Record<
  NotificationCategoryKey,
  ChannelPreference
>;

export interface NotificationCategoryMeta {
  key: NotificationCategoryKey;
  title: string;
  description: string;
}

export const NOTIFICATION_CATEGORIES: NotificationCategoryMeta[] = [
  {
    key: "orderUpdates",
    title: "Order confirmations & status updates",
    description:
      "Receipts, payment verifications, and order cancellation notices.",
  },
  {
    key: "shipmentTracking",
    title: "Shipment & delivery tracking alerts",
    description:
      "Carrier dispatch updates, out-for-delivery pings, and delivery confirmations.",
  },
  {
    key: "returnUpdates",
    title: "Return / RMA & simulated refund updates",
    description:
      "RMA approvals, prepaid return shipping labels, and simulated refund completion.",
  },
  {
    key: "supportReplies",
    title: "Support ticket replies",
    description:
      "Agent responses and AI concierge escalation updates on open support threads.",
  },
  {
    key: "communityModeration",
    title: "Product Q&A & review moderation updates",
    description:
      "Notifications when your review is published or a staff specialist answers your question.",
  },
];

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  orderUpdates: { email: true, sms: false },
  shipmentTracking: { email: true, sms: true },
  returnUpdates: { email: true, sms: false },
  supportReplies: { email: true, sms: false },
  communityModeration: { email: true, sms: false },
};

type Listener = () => void;
const listeners = new Set<Listener>();

let cachedRaw: string | null = null;
let cachedPrefs: NotificationPreferences = DEFAULT_NOTIFICATION_PREFERENCES;

function emitPrefsChange() {
  for (const listener of listeners) {
    listener();
  }
}

function normalizePreferences(rawObj: unknown): NotificationPreferences {
  if (!rawObj || typeof rawObj !== "object") {
    return DEFAULT_NOTIFICATION_PREFERENCES;
  }
  const src = rawObj as Partial<Record<NotificationCategoryKey, Partial<ChannelPreference>>>;
  return {
    orderUpdates: {
      email:
        typeof src.orderUpdates?.email === "boolean"
          ? src.orderUpdates.email
          : DEFAULT_NOTIFICATION_PREFERENCES.orderUpdates.email,
      sms:
        typeof src.orderUpdates?.sms === "boolean"
          ? src.orderUpdates.sms
          : DEFAULT_NOTIFICATION_PREFERENCES.orderUpdates.sms,
    },
    shipmentTracking: {
      email:
        typeof src.shipmentTracking?.email === "boolean"
          ? src.shipmentTracking.email
          : DEFAULT_NOTIFICATION_PREFERENCES.shipmentTracking.email,
      sms:
        typeof src.shipmentTracking?.sms === "boolean"
          ? src.shipmentTracking.sms
          : DEFAULT_NOTIFICATION_PREFERENCES.shipmentTracking.sms,
    },
    returnUpdates: {
      email:
        typeof src.returnUpdates?.email === "boolean"
          ? src.returnUpdates.email
          : DEFAULT_NOTIFICATION_PREFERENCES.returnUpdates.email,
      sms:
        typeof src.returnUpdates?.sms === "boolean"
          ? src.returnUpdates.sms
          : DEFAULT_NOTIFICATION_PREFERENCES.returnUpdates.sms,
    },
    supportReplies: {
      email:
        typeof src.supportReplies?.email === "boolean"
          ? src.supportReplies.email
          : DEFAULT_NOTIFICATION_PREFERENCES.supportReplies.email,
      sms:
        typeof src.supportReplies?.sms === "boolean"
          ? src.supportReplies.sms
          : DEFAULT_NOTIFICATION_PREFERENCES.supportReplies.sms,
    },
    communityModeration: {
      email:
        typeof src.communityModeration?.email === "boolean"
          ? src.communityModeration.email
          : DEFAULT_NOTIFICATION_PREFERENCES.communityModeration.email,
      sms:
        typeof src.communityModeration?.sms === "boolean"
          ? src.communityModeration.sms
          : DEFAULT_NOTIFICATION_PREFERENCES.communityModeration.sms,
    },
  };
}

function readPrefsSnapshot(): NotificationPreferences {
  if (typeof window === "undefined") {
    return DEFAULT_NOTIFICATION_PREFERENCES;
  }
  try {
    const raw = window.localStorage.getItem(NOTIFICATION_PREFS_STORAGE_KEY);
    if (raw === cachedRaw) {
      return cachedPrefs;
    }
    if (!raw) {
      cachedRaw = raw;
      cachedPrefs = DEFAULT_NOTIFICATION_PREFERENCES;
      return cachedPrefs;
    }
    const parsed: unknown = JSON.parse(raw);
    const normalized = normalizePreferences(parsed);
    cachedRaw = raw;
    cachedPrefs = normalized;
    return cachedPrefs;
  } catch {
    cachedRaw = null;
    cachedPrefs = DEFAULT_NOTIFICATION_PREFERENCES;
    return DEFAULT_NOTIFICATION_PREFERENCES;
  }
}

function writePrefsSnapshot(nextPrefs: NotificationPreferences) {
  if (typeof window === "undefined") {
    return;
  }
  try {
    const serialized = JSON.stringify(nextPrefs);
    cachedRaw = serialized;
    cachedPrefs = nextPrefs;
    window.localStorage.setItem(NOTIFICATION_PREFS_STORAGE_KEY, serialized);
    emitPrefsChange();
  } catch {
    // Ignore storage errors cleanly
  }
}

function subscribeToPrefs(listener: Listener): () => void {
  listeners.add(listener);
  if (typeof window === "undefined") {
    return () => {
      listeners.delete(listener);
    };
  }
  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === NOTIFICATION_PREFS_STORAGE_KEY) {
      listener();
    }
  };
  window.addEventListener("storage", handleStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", handleStorage);
  };
}

function getServerPrefsSnapshot(): NotificationPreferences {
  return DEFAULT_NOTIFICATION_PREFERENCES;
}

interface BackendNotificationPrefs {
  orderUpdates: boolean;
  shipmentUpdates: boolean;
  returnUpdates: boolean;
  supportReplies: boolean;
  backInStock: boolean;
  marketingEmails: boolean;
  smsEnabled: boolean;
}

function mapBackendPrefs(raw: BackendNotificationPrefs): NotificationPreferences {
  const sms = Boolean(raw.smsEnabled);
  return {
    orderUpdates: { email: raw.orderUpdates, sms },
    shipmentTracking: { email: raw.shipmentUpdates, sms },
    returnUpdates: { email: raw.returnUpdates, sms },
    supportReplies: { email: raw.supportReplies, sms },
    communityModeration: { email: raw.backInStock, sms },
  };
}

let apiPrefsState: NotificationPreferences = DEFAULT_NOTIFICATION_PREFERENCES;
let apiPrefsLoaded = false;
const apiPrefsListeners = new Set<() => void>();

function emitApiPrefs() {
  for (const l of apiPrefsListeners) l();
}

async function fetchApiPrefs() {
  if (!IS_API_MODE || typeof window === "undefined") return;
  try {
    const raw = await apiGet<BackendNotificationPrefs>(
      "/v1/account/notification-preferences",
      { realm: "customer" }
    );
    apiPrefsState = mapBackendPrefs(raw);
    apiPrefsLoaded = true;
    emitApiPrefs();
  } catch {
    // Ignore when not authenticated
  }
}

function subscribeApiPrefs(listener: () => void): () => void {
  apiPrefsListeners.add(listener);
  return () => {
    apiPrefsListeners.delete(listener);
  };
}

function getApiPrefsSnapshot(): NotificationPreferences {
  return apiPrefsState;
}

export function useNotificationPrefs() {
  const isHydrated = useIsHydrated();
  const storedPrefs = React.useSyncExternalStore(
    subscribeToPrefs,
    readPrefsSnapshot,
    getServerPrefsSnapshot
  );
  const apiPrefs = React.useSyncExternalStore(
    subscribeApiPrefs,
    getApiPrefsSnapshot,
    getServerPrefsSnapshot
  );

  React.useEffect(() => {
    if (!IS_API_MODE) return;
    if (!apiPrefsLoaded) {
      void fetchApiPrefs();
    }
    const onAuthChanged = () => {
      void fetchApiPrefs();
    };
    window.addEventListener("shopmate:auth-changed", onAuthChanged);
    return () => {
      window.removeEventListener("shopmate:auth-changed", onAuthChanged);
    };
  }, []);

  const preferences = isHydrated
    ? IS_API_MODE
      ? apiPrefs
      : storedPrefs
    : DEFAULT_NOTIFICATION_PREFERENCES;

  const setPreference = React.useCallback(
    (
      category: NotificationCategoryKey,
      channel: NotificationChannel,
      enabled: boolean
    ) => {
      if (IS_API_MODE) {
        const next: NotificationPreferences = {
          ...apiPrefsState,
          [category]: {
            ...apiPrefsState[category],
            [channel]: enabled,
          },
        };
        apiPrefsState = next;
        emitApiPrefs();

        const patchBody: Record<string, boolean> = {};
        if (channel === "sms") {
          patchBody.smsEnabled = enabled;
        } else {
          if (category === "orderUpdates") patchBody.orderUpdates = enabled;
          if (category === "shipmentTracking") patchBody.shipmentUpdates = enabled;
          if (category === "returnUpdates") patchBody.returnUpdates = enabled;
          if (category === "supportReplies") patchBody.supportReplies = enabled;
          if (category === "communityModeration") patchBody.backInStock = enabled;
        }
        void apiPatch<BackendNotificationPrefs>(
          "/v1/account/notification-preferences",
          patchBody,
          { realm: "customer" }
        )
          .then((res) => {
            apiPrefsState = mapBackendPrefs(res);
            emitApiPrefs();
          })
          .catch(() => {});
        return;
      }

      const current = readPrefsSnapshot();
      const next: NotificationPreferences = {
        ...current,
        [category]: {
          ...current[category],
          [channel]: enabled,
        },
      };
      writePrefsSnapshot(next);
    },
    []
  );

  const resetPreferences = React.useCallback(() => {
    if (IS_API_MODE) {
      apiPrefsState = DEFAULT_NOTIFICATION_PREFERENCES;
      emitApiPrefs();
      void apiPatch<BackendNotificationPrefs>(
        "/v1/account/notification-preferences",
        {
          orderUpdates: true,
          shipmentUpdates: true,
          returnUpdates: true,
          supportReplies: true,
          backInStock: false,
          smsEnabled: false,
        },
        { realm: "customer" }
      ).catch(() => {});
      return;
    }
    writePrefsSnapshot(DEFAULT_NOTIFICATION_PREFERENCES);
  }, []);

  return {
    preferences,
    categories: NOTIFICATION_CATEGORIES,
    setPreference,
    resetPreferences,
  };
}
