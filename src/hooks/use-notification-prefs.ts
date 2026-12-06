"use client";

import * as React from "react";
import { useIsHydrated } from "@/hooks/use-hydrated";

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

export function useNotificationPrefs() {
  const isHydrated = useIsHydrated();
  const storedPrefs = React.useSyncExternalStore(
    subscribeToPrefs,
    readPrefsSnapshot,
    getServerPrefsSnapshot
  );

  const preferences = isHydrated
    ? storedPrefs
    : DEFAULT_NOTIFICATION_PREFERENCES;

  const setPreference = React.useCallback(
    (
      category: NotificationCategoryKey,
      channel: NotificationChannel,
      enabled: boolean
    ) => {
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
    writePrefsSnapshot(DEFAULT_NOTIFICATION_PREFERENCES);
  }, []);

  return {
    preferences,
    categories: NOTIFICATION_CATEGORIES,
    setPreference,
    resetPreferences,
  };
}
