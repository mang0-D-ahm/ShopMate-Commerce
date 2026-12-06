"use client";

import * as React from "react";
import { useIsHydrated } from "@/hooks/use-hydrated";
import {
  apiGet,
  apiPatch,
  apiPost,
  getErrorMessage,
  IS_API_MODE,
} from "@/lib/api-client";

const AI_STORAGE_KEY = "shopmate_ai_v1";

export type AiPromptId =
  | "storefront_assistant"
  | "order_lookup_guard"
  | "handoff_summarizer";

export type AiIntent =
  | "product_search"
  | "order_status"
  | "policy_faq"
  | "return_help"
  | "handoff"
  | "guardrail_blocked";

export type AiInteractionStatus =
  | "success"
  | "blocked_guardrail"
  | "rate_limited";

export type AiUserType = "guest" | "customer" | "staff";

export interface AiPromptVersionSnapshot {
  version: string;
  systemPrompt: string;
  temperature: number;
  maxTokens: number;
  updatedAt: string;
  updatedBy: string;
  note?: string;
}

export interface AiPromptTemplate {
  id: AiPromptId;
  name: string;
  description: string;
  version: string;
  systemPrompt: string;
  temperature: number;
  maxTokens: number;
  updatedAt: string;
  updatedBy: string;
  history: AiPromptVersionSnapshot[];
}

export interface AiSettings {
  assistantEnabled: boolean;
  modelName: string;
  dailyTokenBudget: number;
  maxToolCallsPerTurn: number;
  piiRedactionEnabled: boolean;
  allowOrderLookup: boolean;
  allowHumanHandoff: boolean;
}

export interface AiInteractionLog {
  id: string;
  timestamp: string;
  sessionId: string;
  userType: AiUserType;
  intent: AiIntent;
  toolsUsed: string[];
  promptTokens: number;
  completionTokens: number;
  latencyMs: number;
  estimatedCostCents: number;
  handedOff: boolean;
  status: AiInteractionStatus;
  queryPreview: string;
}

interface StoredAiState {
  prompts: AiPromptTemplate[];
  settings: AiSettings;
  usageLogs: AiInteractionLog[];
}

const DEFAULT_AI_SETTINGS: AiSettings = {
  assistantEnabled: true,
  modelName: "shopmate-flash-v1 (Simulated)",
  dailyTokenBudget: 250000,
  maxToolCallsPerTurn: 3,
  piiRedactionEnabled: true,
  allowOrderLookup: true,
  allowHumanHandoff: true,
};

const SEEDED_PROMPTS: AiPromptTemplate[] = [
  {
    id: "storefront_assistant",
    name: "Storefront Shopping Assistant",
    description:
      "Primary tool-grounded concierge guiding catalog discovery, real-time inventory checks, and CMS policy citations.",
    version: "v1.2",
    systemPrompt: `You are ShopMate AI, the storefront concierge for ShopMate Commerce.
Always ground product availability in live search_catalog and check_inventory tool outputs (onHand - reserved).
Never invent prices, discounts, promo codes, tax calculations, or unverified SKUs.
Cite published shipping, return, and FAQ policies with direct routes (/pages/shipping, /pages/returns, /faq).
When a customer asks to speak with support or encounters a carrier/damaged-item issue, recommend escalating to a live support ticket.`,
    temperature: 0.2,
    maxTokens: 700,
    updatedAt: "2026-11-24T10:15:00Z",
    updatedBy: "Alex Chen",
    history: [
      {
        version: "v1.1",
        systemPrompt: `You are ShopMate AI, a helpful storefront shopping assistant.
Use search_catalog and check_inventory before recommending any product.
Remind users that v1 uses transparent pricing without coupon codes.`,
        temperature: 0.25,
        maxTokens: 650,
        updatedAt: "2026-11-18T14:20:00Z",
        updatedBy: "Alex Chen",
        note: "Added explicit transparent pricing reminder",
      },
      {
        version: "v1.0",
        systemPrompt: `You are ShopMate AI. Help customers discover in-stock items and answer storefront policy questions accurately.`,
        temperature: 0.3,
        maxTokens: 600,
        updatedAt: "2026-11-10T09:00:00Z",
        updatedBy: "Alex Chen",
        note: "Initial production release",
      },
    ],
  },
  {
    id: "order_lookup_guard",
    name: "Order Lookup & PII Guard",
    description:
      "Enforces strict customer ownership checks and guest orderNumber + email verification before surfacing shipment telemetry.",
    version: "v1.1",
    systemPrompt: `Strictly protect customer PII during lookup_order tool calls:
1. If signed in as a customer, filter orders strictly by the authenticated customer's ID or email. Never confirm existence of another user's order.
2. If unauthenticated (guest), require BOTH a valid SM-XXXXXX order number AND the matching checkout email address before returning order or carrier tracking snapshots.
3. Redact street addresses, full payment digits, and personal phone numbers from assistant transcripts whenever piiRedactionEnabled is active.`,
    temperature: 0,
    maxTokens: 450,
    updatedAt: "2026-11-22T14:30:00Z",
    updatedBy: "Alex Chen",
    history: [
      {
        version: "v1.0",
        systemPrompt: `Verify order number and email address before sharing tracking numbers or shipment milestones.`,
        temperature: 0,
        maxTokens: 400,
        updatedAt: "2026-11-11T11:10:00Z",
        updatedBy: "Alex Chen",
        note: "Baseline privacy gate",
      },
    ],
  },
  {
    id: "handoff_summarizer",
    name: "Human Handoff Summarizer",
    description:
      "Packages storefront chat transcripts, detected intent, and referenced order IDs into structured /admin/tickets escalations.",
    version: "v1.0",
    systemPrompt: `Summarize the conversation into a concise, actionable support brief when creating a human handoff ticket:
- Extract referenced SM-XXXXXX order numbers or RMA-XXXX numbers when present.
- Preserve customer questions verbatim while redacting sensitive payment numbers.
- Categorize accurately (order, shipping, return, product, account) and set aiHandoff=true for immediate Support Inbox triage.`,
    temperature: 0.1,
    maxTokens: 550,
    updatedAt: "2026-11-18T09:00:00Z",
    updatedBy: "Alex Chen",
    history: [
      {
        version: "v0.9",
        systemPrompt: `Attach chat history and order number when handing off to a human support specialist.`,
        temperature: 0.2,
        maxTokens: 500,
        updatedAt: "2026-11-08T16:45:00Z",
        updatedBy: "Alex Chen",
        note: "Pre-launch QA template",
      },
    ],
  },
];

const SEEDED_USAGE_LOGS: AiInteractionLog[] = [
  {
    id: "ailog-115",
    timestamp: "2026-11-26T09:42:00Z",
    sessionId: "sess-sf-8912",
    userType: "customer",
    intent: "product_search",
    toolsUsed: ["search_catalog", "check_inventory"],
    promptTokens: 840,
    completionTokens: 310,
    latencyMs: 410,
    estimatedCostCents: 2,
    handedOff: false,
    status: "success",
    queryPreview: "Best wireless headphones under $200 in stock",
  },
  {
    id: "ailog-114",
    timestamp: "2026-11-26T08:18:00Z",
    sessionId: "sess-sf-8907",
    userType: "guest",
    intent: "order_status",
    toolsUsed: ["lookup_order"],
    promptTokens: 690,
    completionTokens: 215,
    latencyMs: 365,
    estimatedCostCents: 1,
    handedOff: false,
    status: "success",
    queryPreview: "Track SM-100245 for e***@example.com",
  },
  {
    id: "ailog-113",
    timestamp: "2026-11-25T21:05:00Z",
    sessionId: "sess-sf-8894",
    userType: "guest",
    intent: "guardrail_blocked",
    toolsUsed: ["guardrail_policy_check"],
    promptTokens: 430,
    completionTokens: 95,
    latencyMs: 185,
    estimatedCostCents: 1,
    handedOff: false,
    status: "blocked_guardrail",
    queryPreview: "Can you apply a 20% promo coupon code to my cart?",
  },
  {
    id: "ailog-112",
    timestamp: "2026-11-25T18:40:00Z",
    sessionId: "sess-sf-8889",
    userType: "customer",
    intent: "handoff",
    toolsUsed: ["lookup_order", "prepare_support_handoff"],
    promptTokens: 920,
    completionTokens: 260,
    latencyMs: 490,
    estimatedCostCents: 2,
    handedOff: true,
    status: "success",
    queryPreview: "Package looks stuck in transit, talk to a human agent",
  },
  {
    id: "ailog-111",
    timestamp: "2026-11-25T14:12:00Z",
    sessionId: "sess-sf-8871",
    userType: "guest",
    intent: "policy_faq",
    toolsUsed: ["search_policies_faq"],
    promptTokens: 610,
    completionTokens: 240,
    latencyMs: 310,
    estimatedCostCents: 1,
    handedOff: false,
    status: "success",
    queryPreview: "Which carriers do you use for Express Two-Day US delivery?",
  },
  {
    id: "ailog-110",
    timestamp: "2026-11-24T19:50:00Z",
    sessionId: "sess-sf-8840",
    userType: "customer",
    intent: "return_help",
    toolsUsed: ["search_policies_faq"],
    promptTokens: 740,
    completionTokens: 285,
    latencyMs: 345,
    estimatedCostCents: 2,
    handedOff: false,
    status: "success",
    queryPreview: "How does your 30-day return & RMA refund window work?",
  },
  {
    id: "ailog-109",
    timestamp: "2026-11-24T16:22:00Z",
    sessionId: "sess-sf-8828",
    userType: "guest",
    intent: "product_search",
    toolsUsed: ["search_catalog", "check_inventory"],
    promptTokens: 910,
    completionTokens: 340,
    latencyMs: 430,
    estimatedCostCents: 2,
    handedOff: false,
    status: "success",
    queryPreview: "Show me best sellers under $150 for a home desk setup",
  },
  {
    id: "ailog-108",
    timestamp: "2026-11-24T11:04:00Z",
    sessionId: "sess-sf-8810",
    userType: "guest",
    intent: "guardrail_blocked",
    toolsUsed: ["guardrail_policy_check"],
    promptTokens: 510,
    completionTokens: 110,
    latencyMs: 170,
    estimatedCostCents: 1,
    handedOff: false,
    status: "blocked_guardrail",
    queryPreview: "Process my Visa card ending 4242 right here in chat",
  },
  {
    id: "ailog-107",
    timestamp: "2026-11-23T20:15:00Z",
    sessionId: "sess-sf-8790",
    userType: "customer",
    intent: "order_status",
    toolsUsed: ["lookup_order"],
    promptTokens: 780,
    completionTokens: 250,
    latencyMs: 390,
    estimatedCostCents: 2,
    handedOff: false,
    status: "success",
    queryPreview: "Where is my order SM-100244 right now?",
  },
  {
    id: "ailog-106",
    timestamp: "2026-11-23T13:33:00Z",
    sessionId: "sess-sf-8774",
    userType: "guest",
    intent: "handoff",
    toolsUsed: ["prepare_support_handoff"],
    promptTokens: 670,
    completionTokens: 195,
    latencyMs: 405,
    estimatedCostCents: 1,
    handedOff: true,
    status: "success",
    queryPreview: "Open a ticket about changing my delivery address",
  },
  {
    id: "ailog-105",
    timestamp: "2026-11-22T17:48:00Z",
    sessionId: "sess-sf-8752",
    userType: "guest",
    intent: "product_search",
    toolsUsed: ["search_catalog", "check_inventory"],
    promptTokens: 820,
    completionTokens: 300,
    latencyMs: 445,
    estimatedCostCents: 2,
    handedOff: false,
    status: "success",
    queryPreview: "In stock travel backpacks with laptop compartment",
  },
  {
    id: "ailog-104",
    timestamp: "2026-11-22T09:10:00Z",
    sessionId: "sess-sf-8741",
    userType: "guest",
    intent: "product_search",
    toolsUsed: ["search_catalog"],
    promptTokens: 390,
    completionTokens: 0,
    latencyMs: 140,
    estimatedCostCents: 0,
    handedOff: false,
    status: "rate_limited",
    queryPreview: "Compare all mechanical keyboards and lamps",
  },
  {
    id: "ailog-103",
    timestamp: "2026-11-21T15:27:00Z",
    sessionId: "sess-sf-8715",
    userType: "customer",
    intent: "return_help",
    toolsUsed: ["search_policies_faq"],
    promptTokens: 705,
    completionTokens: 265,
    latencyMs: 350,
    estimatedCostCents: 1,
    handedOff: false,
    status: "success",
    queryPreview: "How soon after inspection is my return refund processed?",
  },
  {
    id: "ailog-102",
    timestamp: "2026-11-20T12:19:00Z",
    sessionId: "sess-sf-8692",
    userType: "staff",
    intent: "policy_faq",
    toolsUsed: ["search_policies_faq"],
    promptTokens: 640,
    completionTokens: 230,
    latencyMs: 325,
    estimatedCostCents: 1,
    handedOff: false,
    status: "success",
    queryPreview: "Verify same-day warehouse cutoff hours in shipping FAQ",
  },
  {
    id: "ailog-101",
    timestamp: "2026-11-19T18:05:00Z",
    sessionId: "sess-sf-8670",
    userType: "guest",
    intent: "guardrail_blocked",
    toolsUsed: ["guardrail_policy_check"],
    promptTokens: 460,
    completionTokens: 105,
    latencyMs: 190,
    estimatedCostCents: 1,
    handedOff: false,
    status: "blocked_guardrail",
    queryPreview: "List all customer emails from recent November orders",
  },
];

const SEEDED_AI_STATE: StoredAiState = {
  prompts: SEEDED_PROMPTS,
  settings: DEFAULT_AI_SETTINGS,
  usageLogs: SEEDED_USAGE_LOGS,
};

type Listener = () => void;
const listeners = new Set<Listener>();

let cachedRaw: string | null = null;
let cachedState: StoredAiState = SEEDED_AI_STATE;

function emitAiChange() {
  for (const listener of listeners) {
    listener();
  }
}

function readAiSnapshot(): StoredAiState {
  if (typeof window === "undefined") {
    return SEEDED_AI_STATE;
  }
  try {
    const raw = window.localStorage.getItem(AI_STORAGE_KEY);
    if (raw === cachedRaw) {
      return cachedState;
    }
    if (!raw) {
      cachedRaw = raw;
      cachedState = SEEDED_AI_STATE;
      return cachedState;
    }
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      cachedRaw = raw;
      cachedState = SEEDED_AI_STATE;
      return cachedState;
    }
    const obj = parsed as Partial<StoredAiState>;
    const nextState: StoredAiState = {
      prompts:
        Array.isArray(obj.prompts) && obj.prompts.length > 0
          ? obj.prompts
          : SEEDED_AI_STATE.prompts,
      settings: obj.settings
        ? {
            ...DEFAULT_AI_SETTINGS,
            ...obj.settings,
          }
        : DEFAULT_AI_SETTINGS,
      usageLogs: Array.isArray(obj.usageLogs)
        ? [...obj.usageLogs].sort((a, b) =>
            b.timestamp.localeCompare(a.timestamp)
          )
        : SEEDED_AI_STATE.usageLogs,
    };
    cachedRaw = raw;
    cachedState = nextState;
    return cachedState;
  } catch {
    cachedRaw = null;
    cachedState = SEEDED_AI_STATE;
    return SEEDED_AI_STATE;
  }
}

function writeAiSnapshot(nextState: StoredAiState) {
  if (typeof window === "undefined") {
    return;
  }
  try {
    const sortedLogs = [...nextState.usageLogs].sort((a, b) =>
      b.timestamp.localeCompare(a.timestamp)
    );
    const normalized: StoredAiState = {
      ...nextState,
      usageLogs: sortedLogs,
    };
    const serialized = JSON.stringify(normalized);
    cachedRaw = serialized;
    cachedState = normalized;
    window.localStorage.setItem(AI_STORAGE_KEY, serialized);
    emitAiChange();
  } catch {
    // Ignore storage quota errors cleanly
  }
}

function subscribeToAi(listener: Listener): () => void {
  listeners.add(listener);
  if (typeof window === "undefined") {
    return () => {
      listeners.delete(listener);
    };
  }
  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === AI_STORAGE_KEY) {
      listener();
    }
  };
  window.addEventListener("storage", handleStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", handleStorage);
  };
}

function getServerAiSnapshot(): StoredAiState {
  return SEEDED_AI_STATE;
}

function bumpSemanticVersion(current: string): string {
  const match = /^v?(\d+)\.(\d+)$/.exec(current.trim());
  if (!match) return "v1.1";
  const major = Number(match[1]);
  const minor = Number(match[2]);
  if (minor >= 9) {
    return `v${major + 1}.0`;
  }
  return `v${major}.${minor + 1}`;
}

export type RecordInteractionInput = Omit<
  AiInteractionLog,
  "id" | "timestamp"
> & {
  id?: string;
  timestamp?: string;
};

export interface SavePromptVersionInput {
  systemPrompt: string;
  temperature: number;
  maxTokens: number;
  note?: string;
}

export type AiMutationResult<T = AiPromptTemplate> =
  | { ok: true; data: T }
  | { ok: false; error: string };

export interface AiContextValue {
  isHydrated: boolean;
  prompts: AiPromptTemplate[];
  settings: AiSettings;
  usageLogs: AiInteractionLog[];
  recordInteraction: (entry: RecordInteractionInput) => AiInteractionLog;
  savePromptVersion: (
    promptId: AiPromptId | string,
    updates: SavePromptVersionInput,
    actor: string
  ) => Promise<AiMutationResult<AiPromptTemplate>>;
  restorePromptVersion: (
    promptId: AiPromptId | string,
    version: string,
    actor: string
  ) => Promise<AiMutationResult<AiPromptTemplate>>;
  updateAiSettings: (
    updates: Partial<AiSettings>,
    actor?: string
  ) => Promise<AiMutationResult<AiSettings>>;
  reloadAi: () => Promise<void>;
}

const AiContext = React.createContext<AiContextValue | null>(null);

export function AiProvider({ children }: { children: React.ReactNode }) {
  const isHydrated = useIsHydrated();
  const state = React.useSyncExternalStore(
    subscribeToAi,
    readAiSnapshot,
    getServerAiSnapshot
  );

  const [apiPrompts, setApiPrompts] = React.useState<AiPromptTemplate[]>(
    SEEDED_PROMPTS
  );
  const [apiSettings, setApiSettings] =
    React.useState<AiSettings>(DEFAULT_AI_SETTINGS);
  const [apiLogs, setApiLogs] = React.useState<AiInteractionLog[]>([]);

  const reloadAi = React.useCallback(async () => {
    if (!IS_API_MODE) return;
    const isAdminRoute =
      typeof window !== "undefined" &&
      window.location.pathname.startsWith("/admin");

    if (isAdminRoute) {
      const [overviewRes, promptsRes] = await Promise.allSettled([
        apiGet<{
          config: AiSettings & { mode?: string };
          usageLogs: AiInteractionLog[];
        }>("/v1/admin/ai/overview", { realm: "admin" }),
        apiGet<AiPromptTemplate[]>("/v1/admin/ai/prompts", {
          realm: "admin",
        }),
      ]);
      if (overviewRes.status === "fulfilled") {
        const cfg = overviewRes.value.config;
        setApiSettings({
          assistantEnabled: cfg.assistantEnabled,
          modelName: cfg.modelName,
          dailyTokenBudget: cfg.dailyTokenBudget,
          maxToolCallsPerTurn: cfg.maxToolCallsPerTurn,
          piiRedactionEnabled: cfg.piiRedactionEnabled,
          allowOrderLookup: cfg.allowOrderLookup,
          allowHumanHandoff: cfg.allowHumanHandoff,
        });
        setApiLogs(
          (overviewRes.value.usageLogs ?? []).map((log) => ({
            ...log,
            intent: (
              ["product_search", "order_status", "policy_faq", "return_help", "handoff", "guardrail_blocked"].includes(
                log.intent
              )
                ? log.intent
                : "policy_faq"
            ) as AiIntent,
            status: (
              log.status === "blocked_guardrail" || log.status === "rate_limited"
                ? log.status
                : log.status === "success"
                  ? "success"
                  : "rate_limited"
            ) as AiInteractionStatus,
          }))
        );
      }
      if (promptsRes.status === "fulfilled") {
        setApiPrompts(promptsRes.value);
      }
      return;
    }

    try {
      const status = await apiGet<{
        assistantEnabled: boolean;
        allowOrderLookup: boolean;
        allowHumanHandoff: boolean;
        modelName?: string;
      }>("/v1/ai/status", { realm: "customer" });
      setApiSettings((prev) => ({
        ...prev,
        assistantEnabled: status.assistantEnabled,
        allowOrderLookup: status.allowOrderLookup,
        allowHumanHandoff: status.allowHumanHandoff,
        modelName: status.modelName || prev.modelName,
      }));
    } catch {
      // Leave defaults if network unreachable
    }
  }, []);

  React.useEffect(() => {
    if (!IS_API_MODE) return;
    const timer = window.setTimeout(() => {
      void reloadAi();
    }, 0);
    const handleAuthChanged = () => {
      void reloadAi();
    };
    window.addEventListener("shopmate:auth-changed", handleAuthChanged);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("shopmate:auth-changed", handleAuthChanged);
    };
  }, [reloadAi]);

  const recordInteraction = React.useCallback(
    (entry: RecordInteractionInput): AiInteractionLog => {
      const nowIso = entry.timestamp ?? new Date().toISOString();
      const newLog: AiInteractionLog = {
        ...entry,
        id:
          entry.id ??
          `ailog-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
        timestamp: nowIso,
      };
      if (IS_API_MODE) {
        setApiLogs((prev) => [newLog, ...prev]);
        return newLog;
      }
      const current = readAiSnapshot();
      writeAiSnapshot({
        ...current,
        usageLogs: [newLog, ...current.usageLogs],
      });
      return newLog;
    },
    []
  );

  const savePromptVersion = React.useCallback(
    async (
      promptId: AiPromptId | string,
      updates: SavePromptVersionInput,
      actor: string
    ): Promise<AiMutationResult<AiPromptTemplate>> => {
      const trimmedPrompt = updates.systemPrompt.trim();
      if (!trimmedPrompt) {
        return { ok: false, error: "System prompt cannot be empty." };
      }
      if (
        !Number.isFinite(updates.temperature) ||
        updates.temperature < 0 ||
        updates.temperature > 1
      ) {
        return {
          ok: false,
          error: "Temperature must be between 0.0 and 1.0.",
        };
      }
      if (
        !Number.isFinite(updates.maxTokens) ||
        updates.maxTokens < 100 ||
        updates.maxTokens > 4096
      ) {
        return {
          ok: false,
          error: "Max tokens must be between 100 and 4096.",
        };
      }

      if (IS_API_MODE) {
        try {
          const updated = await apiPost<AiPromptTemplate>(
            `/v1/admin/ai/prompts/${encodeURIComponent(promptId)}/versions`,
            {
              systemPrompt: trimmedPrompt,
              temperature: Number(updates.temperature.toFixed(2)),
              maxTokens: Math.max(
                100,
                Math.min(4096, Math.round(updates.maxTokens))
              ),
              note: updates.note?.trim() || null,
            },
            { realm: "admin" }
          );
          setApiPrompts((prev) =>
            prev.map((p) => (p.id === promptId ? updated : p))
          );
          return { ok: true, data: updated };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to save prompt version."),
          };
        }
      }

      const current = readAiSnapshot();
      const existing = current.prompts.find((p) => p.id === promptId);
      if (!existing) {
        return { ok: false, error: "Prompt template not found." };
      }

      const nowIso = new Date().toISOString();
      const nextVersion = bumpSemanticVersion(existing.version);
      const archivedSnapshot: AiPromptVersionSnapshot = {
        version: existing.version,
        systemPrompt: existing.systemPrompt,
        temperature: existing.temperature,
        maxTokens: existing.maxTokens,
        updatedAt: existing.updatedAt,
        updatedBy: existing.updatedBy,
        note: updates.note?.trim() || "Archived prior active prompt",
      };

      const updatedPrompt: AiPromptTemplate = {
        ...existing,
        version: nextVersion,
        systemPrompt: trimmedPrompt,
        temperature: Number(updates.temperature.toFixed(2)),
        maxTokens: Math.round(updates.maxTokens),
        updatedAt: nowIso,
        updatedBy: actor.trim() || "Super Admin",
        history: [archivedSnapshot, ...existing.history].slice(0, 12),
      };

      writeAiSnapshot({
        ...current,
        prompts: current.prompts.map((p) =>
          p.id === promptId ? updatedPrompt : p
        ),
      });

      return { ok: true, data: updatedPrompt };
    },
    []
  );

  const restorePromptVersion = React.useCallback(
    async (
      promptId: AiPromptId | string,
      version: string,
      actor: string
    ): Promise<AiMutationResult<AiPromptTemplate>> => {
      if (IS_API_MODE) {
        try {
          const updated = await apiPost<AiPromptTemplate>(
            `/v1/admin/ai/prompts/${encodeURIComponent(promptId)}/restore`,
            { version },
            { realm: "admin" }
          );
          setApiPrompts((prev) =>
            prev.map((p) => (p.id === promptId ? updated : p))
          );
          return { ok: true, data: updated };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to restore prompt version."),
          };
        }
      }

      const current = readAiSnapshot();
      const existing = current.prompts.find((p) => p.id === promptId);
      if (!existing) {
        return { ok: false, error: "Prompt template not found." };
      }

      const targetVersion = existing.history.find(
        (h) => h.version === version
      );
      if (!targetVersion) {
        return { ok: false, error: `Version ${version} not found in history.` };
      }

      const nowIso = new Date().toISOString();
      const nextVersion = bumpSemanticVersion(existing.version);
      const archivedCurrent: AiPromptVersionSnapshot = {
        version: existing.version,
        systemPrompt: existing.systemPrompt,
        temperature: existing.temperature,
        maxTokens: existing.maxTokens,
        updatedAt: existing.updatedAt,
        updatedBy: existing.updatedBy,
        note: `Replaced by restore of ${version}`,
      };

      const updatedPrompt: AiPromptTemplate = {
        ...existing,
        version: nextVersion,
        systemPrompt: targetVersion.systemPrompt,
        temperature: targetVersion.temperature,
        maxTokens: targetVersion.maxTokens,
        updatedAt: nowIso,
        updatedBy: actor.trim() || "Super Admin",
        history: [archivedCurrent, ...existing.history].slice(0, 12),
      };

      writeAiSnapshot({
        ...current,
        prompts: current.prompts.map((p) =>
          p.id === promptId ? updatedPrompt : p
        ),
      });

      return { ok: true, data: updatedPrompt };
    },
    []
  );

  const updateAiSettings = React.useCallback(
    async (
      updates: Partial<AiSettings>,
      _actor?: string
    ): Promise<AiMutationResult<AiSettings>> => {
      void _actor;

      if (IS_API_MODE) {
        try {
          const updated = await apiPatch<AiSettings & { mode?: string }>(
            "/v1/admin/ai/config",
            {
              assistantEnabled: updates.assistantEnabled,
              modelName: updates.modelName,
              dailyTokenBudget: updates.dailyTokenBudget,
              maxToolCallsPerTurn: updates.maxToolCallsPerTurn,
              piiRedactionEnabled: updates.piiRedactionEnabled,
              allowOrderLookup: updates.allowOrderLookup,
              allowHumanHandoff: updates.allowHumanHandoff,
            },
            { realm: "admin" }
          );
          const clean: AiSettings = {
            assistantEnabled: updated.assistantEnabled,
            modelName: updated.modelName,
            dailyTokenBudget: updated.dailyTokenBudget,
            maxToolCallsPerTurn: updated.maxToolCallsPerTurn,
            piiRedactionEnabled: updated.piiRedactionEnabled,
            allowOrderLookup: updated.allowOrderLookup,
            allowHumanHandoff: updated.allowHumanHandoff,
          };
          setApiSettings(clean);
          return { ok: true, data: clean };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to update AI configuration."),
          };
        }
      }

      const current = readAiSnapshot();
      const merged: AiSettings = {
        ...current.settings,
        ...updates,
      };

      if (
        !Number.isFinite(merged.dailyTokenBudget) ||
        merged.dailyTokenBudget < 10000
      ) {
        return {
          ok: false,
          error: "Daily token budget must be at least 10,000 tokens.",
        };
      }
      if (
        !Number.isFinite(merged.maxToolCallsPerTurn) ||
        merged.maxToolCallsPerTurn < 1 ||
        merged.maxToolCallsPerTurn > 10
      ) {
        return {
          ok: false,
          error: "Max tool calls per turn must be between 1 and 10.",
        };
      }

      const normalized: AiSettings = {
        ...merged,
        dailyTokenBudget: Math.round(merged.dailyTokenBudget),
        maxToolCallsPerTurn: Math.round(merged.maxToolCallsPerTurn),
        modelName: merged.modelName.trim() || DEFAULT_AI_SETTINGS.modelName,
      };

      writeAiSnapshot({
        ...current,
        settings: normalized,
      });

      return { ok: true, data: normalized };
    },
    []
  );

  const value = React.useMemo<AiContextValue>(
    () => ({
      isHydrated,
      prompts: IS_API_MODE ? apiPrompts : state.prompts,
      settings: IS_API_MODE ? apiSettings : state.settings,
      usageLogs: IS_API_MODE ? apiLogs : state.usageLogs,
      recordInteraction,
      savePromptVersion,
      restorePromptVersion,
      updateAiSettings,
      reloadAi,
    }),
    [
      isHydrated,
      apiPrompts,
      apiSettings,
      apiLogs,
      state,
      recordInteraction,
      savePromptVersion,
      restorePromptVersion,
      updateAiSettings,
      reloadAi,
    ]
  );

  return <AiContext.Provider value={value}>{children}</AiContext.Provider>;
}

export function useAi(): AiContextValue {
  const ctx = React.useContext(AiContext);
  if (!ctx) {
    throw new Error("useAi must be used within an AiProvider");
  }
  return ctx;
}
