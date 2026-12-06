"use client";

import { cn } from "cn";
import {
  Activity,
  Bot,
  Coins,
  Eye,
  FileCode2,
  Headset,
  History,
  Lock,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import Link from "next/link";
import * as React from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import { RestrictedAccessCard } from "@/components/admin/restricted-access-card";
import { StatusBadge } from "@/components/shared/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAdminSystem } from "@/context/admin-system-context";
import {
  type AiIntent,
  type AiInteractionStatus,
  type AiPromptTemplate,
  type AiSettings,
  useAi,
} from "@/context/ai-context";
import { useAuth } from "@/context/auth-context";
import {
  canEditAiPromptsAndConfig,
  canViewAiUsage,
  shouldMaskCustomerPii,
} from "@/lib/commerce-rules";
import { formatDate, formatMoney, formatStatusLabel } from "@/lib/format";

const ALL_INTENTS: AiIntent[] = [
  "product_search",
  "order_status",
  "policy_faq",
  "return_help",
  "handoff",
  "guardrail_blocked",
];

const ALL_STATUSES: AiInteractionStatus[] = [
  "success",
  "blocked_guardrail",
  "rate_limited",
];

const INTENT_SHORT_LABELS: Record<AiIntent, string> = {
  product_search: "Product Search",
  order_status: "Order Status",
  policy_faq: "Policy / FAQ",
  return_help: "Returns Help",
  handoff: "Handoff",
  guardrail_blocked: "Guardrail",
};

const shortDayFmt = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

function formatUtcTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toISOString().replace("T", " ").slice(0, 16) + " UTC";
}

function maskQueryPiiForAnalyst(preview: string): string {
  return preview
    .replace(
      /([a-zA-Z0-9._%+-])[a-zA-Z0-9._%+-]*@([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g,
      "$1***@$2"
    )
    .replace(/\bSM-\d{4,8}\b/gi, "SM-******")
    .replace(/(\+?\d[\d\s\-().]{8,}\d)/g, "(***) ***-****");
}

export function AiAdminSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-24 w-full rounded-xl" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Skeleton className="h-28 rounded-xl" />
        <Skeleton className="h-28 rounded-xl" />
        <Skeleton className="h-28 rounded-xl" />
        <Skeleton className="h-28 rounded-xl" />
      </div>
      <Skeleton className="h-10 w-96 rounded-lg" />
      <Skeleton className="h-80 w-full rounded-xl" />
    </div>
  );
}

export function AiAdminClient() {
  const { currentUser } = useAuth();
  const {
    prompts,
    settings,
    usageLogs,
    savePromptVersion,
    restorePromptVersion,
    updateAiSettings,
  } = useAi();
  const { recordAuditLog } = useAdminSystem();

  const activeRole = currentUser?.staffRole;
  const canView = canViewAiUsage(activeRole);
  const canWrite = canEditAiPromptsAndConfig(activeRole);
  const maskPii = shouldMaskCustomerPii(activeRole);

  // Tab 1 filters
  const [searchQuery, setSearchQuery] = React.useState("");
  const [intentFilter, setIntentFilter] = React.useState<string>("all");
  const [statusFilter, setStatusFilter] = React.useState<string>("all");

  // Tab 2 prompt editor draft
  const initialPrompt = prompts[0];
  const [selectedPromptId, setSelectedPromptId] = React.useState<string>(
    initialPrompt?.id ?? "storefront_assistant"
  );
  const [draftVersionNote, setDraftVersionNote] = React.useState("");

  const selectedPrompt: AiPromptTemplate | undefined = React.useMemo(
    () => prompts.find((p) => p.id === selectedPromptId) ?? prompts[0],
    [prompts, selectedPromptId]
  );

  const [promptDraftOverride, setPromptDraftOverride] = React.useState<{
    base?: AiPromptTemplate;
    systemPrompt: string;
    temperature: string;
    maxTokens: string;
  } | null>(null);

  const draftSystemPrompt =
    promptDraftOverride && promptDraftOverride.base === selectedPrompt
      ? promptDraftOverride.systemPrompt
      : (selectedPrompt?.systemPrompt ?? "");
  const draftTemperature =
    promptDraftOverride && promptDraftOverride.base === selectedPrompt
      ? promptDraftOverride.temperature
      : String(selectedPrompt?.temperature ?? 0.2);
  const draftMaxTokens =
    promptDraftOverride && promptDraftOverride.base === selectedPrompt
      ? promptDraftOverride.maxTokens
      : String(selectedPrompt?.maxTokens ?? 700);

  const setDraftSystemPrompt = (val: string) => {
    setPromptDraftOverride({
      base: selectedPrompt,
      systemPrompt: val,
      temperature: draftTemperature,
      maxTokens: draftMaxTokens,
    });
  };
  const setDraftTemperature = (val: string) => {
    setPromptDraftOverride({
      base: selectedPrompt,
      systemPrompt: draftSystemPrompt,
      temperature: val,
      maxTokens: draftMaxTokens,
    });
  };
  const setDraftMaxTokens = (val: string) => {
    setPromptDraftOverride({
      base: selectedPrompt,
      systemPrompt: draftSystemPrompt,
      temperature: draftTemperature,
      maxTokens: val,
    });
  };

  // Tab 3 settings draft synced cleanly with external settings updates
  const [settingsOverride, setSettingsOverride] = React.useState<{
    base: AiSettings;
    draft: AiSettings;
  } | null>(null);

  const draftSettings =
    settingsOverride && settingsOverride.base === settings
      ? settingsOverride.draft
      : settings;

  const setDraftSettings = (
    updater: AiSettings | ((prev: AiSettings) => AiSettings)
  ) => {
    setSettingsOverride((prev) => {
      const current = prev && prev.base === settings ? prev.draft : settings;
      const next = typeof updater === "function" ? updater(current) : updater;
      return { base: settings, draft: next };
    });
  };

  // Metrics & KPIs
  const kpis = React.useMemo(() => {
    const totalInteractions = usageLogs.length;
    let totalTokens = 0;
    let totalLatency = 0;
    let totalCostCents = 0;
    let handedOffCount = 0;
    let blockedCount = 0;
    let customerCount = 0;
    let guestCount = 0;

    for (const log of usageLogs) {
      totalTokens += log.promptTokens + log.completionTokens;
      totalLatency += log.latencyMs;
      totalCostCents += log.estimatedCostCents;
      if (log.handedOff) handedOffCount += 1;
      if (log.status === "blocked_guardrail") blockedCount += 1;
      if (log.userType === "customer") customerCount += 1;
      else if (log.userType === "guest") guestCount += 1;
    }

    const avgLatencyMs =
      totalInteractions > 0 ? Math.round(totalLatency / totalInteractions) : 0;
    const handoffPct =
      totalInteractions > 0
        ? Math.round((handedOffCount / totalInteractions) * 100)
        : 0;
    const budgetPct = Math.min(
      100,
      Math.round(
        (totalTokens / Math.max(1, settings.dailyTokenBudget)) * 100
      )
    );

    return {
      totalInteractions,
      totalTokens,
      avgLatencyMs,
      totalCostCents,
      handedOffCount,
      handoffPct,
      blockedCount,
      budgetPct,
      customerCount,
      guestCount,
    };
  }, [usageLogs, settings.dailyTokenBudget]);

  // Chart 1: Daily Token & Interaction Volume
  const dailySeries = React.useMemo(() => {
    const map = new Map<
      string,
      { dayKey: string; label: string; tokens: number; interactions: number }
    >();

    for (const log of usageLogs) {
      const dayKey = log.timestamp.slice(0, 10);
      if (!dayKey) continue;
      const parsed = Date.parse(`${dayKey}T00:00:00Z`);
      const label = Number.isNaN(parsed)
        ? dayKey
        : shortDayFmt.format(new Date(parsed));
      const existing = map.get(dayKey) ?? {
        dayKey,
        label,
        tokens: 0,
        interactions: 0,
      };
      existing.tokens += log.promptTokens + log.completionTokens;
      existing.interactions += 1;
      map.set(dayKey, existing);
    }

    return Array.from(map.values()).sort((a, b) =>
      a.dayKey.localeCompare(b.dayKey)
    );
  }, [usageLogs]);

  // Chart 2: Intent Distribution
  const intentSeries = React.useMemo(() => {
    const counts = new Map<AiIntent, number>();
    for (const intent of ALL_INTENTS) {
      counts.set(intent, 0);
    }
    for (const log of usageLogs) {
      counts.set(log.intent, (counts.get(log.intent) ?? 0) + 1);
    }
    return ALL_INTENTS.map((intent) => ({
      intent,
      label: INTENT_SHORT_LABELS[intent],
      count: counts.get(intent) ?? 0,
    }));
  }, [usageLogs]);

  // Filtered Interaction Logs
  const filteredLogs = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return usageLogs.filter((log) => {
      if (intentFilter !== "all" && log.intent !== intentFilter) return false;
      if (statusFilter !== "all" && log.status !== statusFilter) return false;
      if (!q) return true;
      const preview = maskPii
        ? maskQueryPiiForAnalyst(log.queryPreview)
        : log.queryPreview;
      return (
        preview.toLowerCase().includes(q) ||
        log.sessionId.toLowerCase().includes(q) ||
        log.toolsUsed.some((t) => t.toLowerCase().includes(q)) ||
        log.userType.toLowerCase().includes(q)
      );
    });
  }, [usageLogs, intentFilter, statusFilter, searchQuery, maskPii]);

  const handleSelectPrompt = (prompt: AiPromptTemplate) => {
    setSelectedPromptId(prompt.id);
    setDraftSystemPrompt(prompt.systemPrompt);
    setDraftTemperature(String(prompt.temperature));
    setDraftMaxTokens(String(prompt.maxTokens));
    setDraftVersionNote("");
  };

  const handleToggleAssistantLive = async (checked: boolean) => {
    if (!canWrite || !currentUser) return;
    const res = await updateAiSettings(
      { assistantEnabled: checked },
      currentUser.fullName
    );
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    setDraftSettings((prev) => ({ ...prev, assistantEnabled: checked }));
    recordAuditLog({
      actorId: currentUser.id,
      actorName: currentUser.fullName,
      actorRole: currentUser.staffRole ?? "super_admin",
      action: "ai.assistant.toggle",
      resourceType: "AiSettings",
      resourceId: "storefront_assistant",
      summary: `${checked ? "Enabled" : "Paused"} Storefront AI Shopping Assistant`,
      metadata: { assistantEnabled: checked },
    });
    toast.success(
      checked
        ? "Storefront AI Assistant enabled live"
        : "Storefront AI Assistant paused"
    );
  };

  const handleSavePromptVersion = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canWrite || !currentUser || !selectedPrompt) return;

    const temperature = Number(draftTemperature);
    const maxTokens = Number(draftMaxTokens);

    const res = await savePromptVersion(
      selectedPrompt.id,
      {
        systemPrompt: draftSystemPrompt,
        temperature,
        maxTokens,
        note: draftVersionNote,
      },
      currentUser.fullName
    );

    if (!res.ok) {
      toast.error(res.error);
      return;
    }

    setDraftVersionNote("");
    recordAuditLog({
      actorId: currentUser.id,
      actorName: currentUser.fullName,
      actorRole: currentUser.staffRole ?? "super_admin",
      action: "ai.prompt.save_version",
      resourceType: "AiPromptTemplate",
      resourceId: res.data.id,
      summary: `Published ${res.data.name} (${res.data.version})`,
      metadata: {
        version: res.data.version,
        temperature: res.data.temperature,
        maxTokens: res.data.maxTokens,
      },
    });
    toast.success(`Saved ${res.data.name} ${res.data.version}`);
  };

  const handleRestoreVersion = async (version: string) => {
    if (!canWrite || !currentUser || !selectedPrompt) return;
    const res = await restorePromptVersion(
      selectedPrompt.id,
      version,
      currentUser.fullName
    );
    if (!res.ok) {
      toast.error(res.error);
      return;
    }

    setDraftSystemPrompt(res.data.systemPrompt);
    setDraftTemperature(String(res.data.temperature));
    setDraftMaxTokens(String(res.data.maxTokens));
    setDraftVersionNote("");

    recordAuditLog({
      actorId: currentUser.id,
      actorName: currentUser.fullName,
      actorRole: currentUser.staffRole ?? "super_admin",
      action: "ai.prompt.restore_version",
      resourceType: "AiPromptTemplate",
      resourceId: res.data.id,
      summary: `Restored ${res.data.name} from ${version} as ${res.data.version}`,
      metadata: {
        restoredFrom: version,
        activeVersion: res.data.version,
      },
    });
    toast.success(`Restored ${version} as active ${res.data.version}`);
  };

  const handleSaveAiConfig = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canWrite || !currentUser) return;

    const res = await updateAiSettings(draftSettings, currentUser.fullName);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }

    setDraftSettings(res.data);
    recordAuditLog({
      actorId: currentUser.id,
      actorName: currentUser.fullName,
      actorRole: currentUser.staffRole ?? "super_admin",
      action: "ai.settings.update",
      resourceType: "AiSettings",
      resourceId: "shopmate_ai_v1",
      summary: "Updated AI assistant guardrails, budget, and tool permissions",
      metadata: {
        assistantEnabled: res.data.assistantEnabled,
        dailyTokenBudget: res.data.dailyTokenBudget,
        maxToolCallsPerTurn: res.data.maxToolCallsPerTurn,
        piiRedactionEnabled: res.data.piiRedactionEnabled,
        allowOrderLookup: res.data.allowOrderLookup,
        allowHumanHandoff: res.data.allowHumanHandoff,
      },
    });
    toast.success("AI configuration and guardrails saved");
  };

  if (!canView) {
    return (
      <RestrictedAccessCard
        role={activeRole}
        areaName="AI Usage & Prompts"
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-4 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
              AI Usage & Prompts
            </h1>
            <Badge
              variant="outline"
              className={cn(
                "font-medium",
                settings.assistantEnabled
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : "border-rose-200 bg-rose-50 text-rose-700"
              )}
            >
              {settings.assistantEnabled ? "Active" : "Paused"}
            </Badge>
            <Badge
              variant="outline"
              className="border-zinc-200 bg-zinc-50 font-mono text-xs text-zinc-700"
            >
              {settings.modelName}
            </Badge>
          </div>
          <p className="mt-1 text-sm text-zinc-600">
            Monitor Storefront concierge telemetry, manage versioned system
            prompts, and enforce PII/order lookup guardrails.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-zinc-200 bg-zinc-50 px-3.5 py-2.5">
          <div className="text-right">
            <p className="text-xs font-medium text-zinc-900">
              Storefront Assistant
            </p>
            <p className="text-[11px] text-zinc-500">
              {canWrite ? "Live storefront toggle" : "Super Admin control only"}
            </p>
          </div>
          <Switch
            aria-label="Toggle Storefront AI Assistant"
            checked={settings.assistantEnabled}
            disabled={!canWrite}
            onCheckedChange={handleToggleAssistantLive}
          />
        </div>
      </div>

      {/* Read-Only / PII Masking Banner */}
      {!canWrite ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-sm text-amber-900">
          <div className="flex items-center gap-2.5">
            <Eye className="size-4 shrink-0 text-amber-700" />
            <span>
              <strong>Read-Only Access:</strong>{" "}
              {maskPii
                ? "Analyst role masks query PII and locks prompt & guardrail edits."
                : "Store Managers can monitor telemetry and logs; Super Admin access is required to edit prompts or guardrails."}
            </span>
          </div>
          <Badge
            variant="outline"
            className="border-amber-300 bg-white text-xs text-amber-800"
          >
            <Lock className="mr-1 size-3" />
            Config Locked
          </Badge>
        </div>
      ) : null}

      {/* 4 Compact KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-zinc-500">
              Total Interactions
            </p>
            <Bot className="size-4 text-indigo-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-zinc-900">
            {kpis.totalInteractions.toLocaleString()}
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            {kpis.customerCount} customer · {kpis.guestCount} guest sessions
          </p>
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-zinc-500">
              Tokens Consumed
            </p>
            <Activity className="size-4 text-indigo-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-zinc-900">
            {kpis.totalTokens.toLocaleString()}
          </p>
          <div className="mt-2 space-y-1">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-100">
              <div
                className="h-full rounded-full bg-indigo-600 transition-all"
                style={{ width: `${kpis.budgetPct}%` }}
              />
            </div>
            <p className="font-mono text-[11px] text-zinc-500">
              {kpis.budgetPct}% of {settings.dailyTokenBudget.toLocaleString()}{" "}
              daily budget
            </p>
          </div>
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-zinc-500">
              Avg Latency & Est. Cost
            </p>
            <Coins className="size-4 text-emerald-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-zinc-900">
            {kpis.avgLatencyMs} ms
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            Simulated spend:{" "}
            <span className="font-mono font-medium text-zinc-800">
              {formatMoney(kpis.totalCostCents)}
            </span>
          </p>
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-zinc-500">
              Handoff & Guardrail Rate
            </p>
            <Headset className="size-4 text-amber-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-zinc-900">
            {kpis.handoffPct}%
          </p>
          <div className="mt-1 flex items-center justify-between text-xs text-zinc-500">
            <span>
              {kpis.handedOffCount} escalated · {kpis.blockedCount} blocked
            </span>
            <Link
              href="/admin/tickets"
              className="font-medium text-indigo-600 hover:underline"
            >
              Tickets →
            </Link>
          </div>
        </div>
      </div>

      {/* 3 Tabbed Sections */}
      <Tabs defaultValue="telemetry" className="space-y-4">
        <TabsList className="bg-zinc-100 p-1">
          <TabsTrigger value="telemetry">Usage & Telemetry</TabsTrigger>
          <TabsTrigger value="prompts">System Prompts</TabsTrigger>
          <TabsTrigger value="guardrails">Guardrails & Config</TabsTrigger>
        </TabsList>

        {/* Tab 1: Usage & Telemetry */}
        <TabsContent value="telemetry" className="space-y-6">
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
            {/* Daily Token & Interaction Volume AreaChart */}
            <div className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm xl:col-span-8">
              <div className="mb-4 flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-zinc-900">
                    Daily Token & Interaction Volume
                  </h2>
                  <p className="text-xs text-zinc-500">
                    Total prompt + completion tokens processed per UTC day
                  </p>
                </div>
              </div>
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height={288} minWidth={0}>
                  <AreaChart
                    data={dailySeries}
                    margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="aiTokensFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#4f46e5" stopOpacity={0.25} />
                        <stop offset="95%" stopColor="#4f46e5" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: "#71717a" }}
                      axisLine={{ stroke: "#e4e4e7" }}
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: "#71717a" }}
                      axisLine={{ stroke: "#e4e4e7" }}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#ffffff",
                        borderColor: "#e4e4e7",
                        borderRadius: "8px",
                        fontSize: "12px",
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: "12px" }} />
                    <Area
                      type="monotone"
                      dataKey="tokens"
                      name="Tokens"
                      stroke="#4f46e5"
                      strokeWidth={2}
                      fill="url(#aiTokensFill)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Intent Distribution BarChart */}
            <div className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm xl:col-span-4">
              <div className="mb-4">
                <h2 className="text-base font-semibold text-zinc-900">
                  Intent Distribution
                </h2>
                <p className="text-xs text-zinc-500">
                  Breakdown by classified shopper intent
                </p>
              </div>
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height={288} minWidth={0}>
                  <BarChart
                    data={intentSeries}
                    layout="vertical"
                    margin={{ top: 4, right: 16, left: 8, bottom: 4 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="#e4e4e7"
                      horizontal={false}
                    />
                    <XAxis
                      type="number"
                      allowDecimals={false}
                      tick={{ fontSize: 11, fill: "#71717a" }}
                    />
                    <YAxis
                      type="category"
                      dataKey="label"
                      width={96}
                      tick={{ fontSize: 11, fill: "#3f3f46" }}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#ffffff",
                        borderColor: "#e4e4e7",
                        borderRadius: "8px",
                        fontSize: "12px",
                      }}
                    />
                    <Bar
                      dataKey="count"
                      name="Interactions"
                      fill="#4f46e5"
                      radius={[0, 6, 6, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Filterable Recent Interactions Log */}
          <div className="rounded-xl border border-zinc-200 bg-white shadow-sm">
            <div className="flex flex-col gap-3 border-b border-zinc-200 p-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-base font-semibold text-zinc-900">
                  Recent Interactions Log
                </h2>
                <p className="text-xs text-zinc-500">
                  Live append-only telemetry from storefront & customer sessions (
                  {filteredLogs.length} shown)
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-full sm:w-56">
                  <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-zinc-400" />
                  <Input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search query, session, tool..."
                    className="h-9 pl-8 text-xs"
                  />
                </div>

                <Select value={intentFilter} onValueChange={setIntentFilter}>
                  <SelectTrigger className="h-9 w-40 text-xs">
                    <SelectValue placeholder="All intents" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Intents</SelectItem>
                    {ALL_INTENTS.map((intent) => (
                      <SelectItem key={intent} value={intent}>
                        {INTENT_SHORT_LABELS[intent]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <Select value={statusFilter} onValueChange={setStatusFilter}>
                  <SelectTrigger className="h-9 w-40 text-xs">
                    <SelectValue placeholder="All statuses" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Statuses</SelectItem>
                    {ALL_STATUSES.map((st) => (
                      <SelectItem key={st} value={st}>
                        {formatStatusLabel(st)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                {searchQuery ||
                intentFilter !== "all" ||
                statusFilter !== "all" ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setSearchQuery("");
                      setIntentFilter("all");
                      setStatusFilter("all");
                    }}
                    className="h-9 px-2 text-xs text-zinc-600"
                  >
                    <X className="mr-1 size-3.5" />
                    Clear
                  </Button>
                ) : null}
              </div>
            </div>

            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="bg-zinc-50/70">
                    <TableHead className="text-xs">Timestamp (UTC)</TableHead>
                    <TableHead className="text-xs">User</TableHead>
                    <TableHead className="text-xs">Intent</TableHead>
                    <TableHead className="text-xs">Tools Called</TableHead>
                    <TableHead className="text-right text-xs">Tokens</TableHead>
                    <TableHead className="text-right text-xs">Latency</TableHead>
                    <TableHead className="text-xs">Handoff</TableHead>
                    <TableHead className="text-xs">Status</TableHead>
                    <TableHead className="text-xs">Query Preview</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredLogs.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={9}
                        className="py-10 text-center text-sm text-zinc-500"
                      >
                        No AI interaction logs match your active filters.
                      </TableCell>
                    </TableRow>
                  ) : (
                    filteredLogs.map((log) => {
                      const totalTokens =
                        log.promptTokens + log.completionTokens;
                      const previewText = maskPii
                        ? maskQueryPiiForAnalyst(log.queryPreview)
                        : log.queryPreview;

                      return (
                        <TableRow key={log.id}>
                          <TableCell className="whitespace-nowrap font-mono text-xs text-zinc-600">
                            {formatUtcTimestamp(log.timestamp)}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-xs capitalize text-zinc-700">
                            {log.userType}
                          </TableCell>
                          <TableCell className="whitespace-nowrap">
                            <Badge
                              variant="outline"
                              className="border-zinc-200 bg-zinc-50 text-xs font-medium text-zinc-800"
                            >
                              {INTENT_SHORT_LABELS[log.intent]}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-wrap gap-1">
                              {log.toolsUsed.map((tool) => (
                                <code
                                  key={tool}
                                  className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[11px] text-zinc-800"
                                >
                                  {tool}
                                </code>
                              ))}
                            </div>
                          </TableCell>
                          <TableCell className="text-right font-mono text-xs text-zinc-800">
                            {totalTokens.toLocaleString()}
                          </TableCell>
                          <TableCell className="text-right font-mono text-xs text-zinc-600">
                            {log.latencyMs} ms
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-xs">
                            {log.handedOff ? (
                              <Badge
                                variant="outline"
                                className="border-indigo-200 bg-indigo-50 text-indigo-700"
                              >
                                Escalated
                              </Badge>
                            ) : (
                              <span className="text-zinc-400">—</span>
                            )}
                          </TableCell>
                          <TableCell className="whitespace-nowrap">
                            <StatusBadge status={log.status} />
                          </TableCell>
                          <TableCell className="max-w-xs truncate text-xs text-zinc-600">
                            {previewText}
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </div>
          </div>
        </TabsContent>

        {/* Tab 2: System Prompts */}
        <TabsContent value="prompts">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Prompt Selector List */}
            <div className="space-y-3 lg:col-span-4">
              {prompts.map((prompt) => {
                const isSelected = prompt.id === selectedPrompt?.id;
                return (
                  <button
                    key={prompt.id}
                    type="button"
                    onClick={() => handleSelectPrompt(prompt)}
                    className={cn(
                      "w-full rounded-xl border p-4 text-left transition-all",
                      isSelected
                        ? "border-indigo-600 bg-indigo-50/40 shadow-sm"
                        : "border-zinc-200 bg-white hover:border-zinc-300"
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <FileCode2
                          className={cn(
                            "size-4 shrink-0",
                            isSelected ? "text-indigo-600" : "text-zinc-500"
                          )}
                        />
                        <span className="text-sm font-semibold text-zinc-900">
                          {prompt.name}
                        </span>
                      </div>
                      <Badge
                        variant="outline"
                        className="border-indigo-200 bg-indigo-50 font-mono text-[11px] text-indigo-700"
                      >
                        {prompt.version}
                      </Badge>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-zinc-600">
                      {prompt.description}
                    </p>
                    <p className="mt-2 font-mono text-[11px] text-zinc-500">
                      Updated {formatDate(prompt.updatedAt)} · {prompt.updatedBy}
                    </p>
                  </button>
                );
              })}
            </div>

            {/* Active Prompt Editor + History */}
            {selectedPrompt ? (
              <div className="space-y-6 lg:col-span-8">
                <form
                  onSubmit={handleSavePromptVersion}
                  className="space-y-4 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 pb-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <h2 className="text-base font-semibold text-zinc-900">
                          {selectedPrompt.name}
                        </h2>
                        <Badge
                          variant="outline"
                          className="border-indigo-200 bg-indigo-50 font-mono text-xs text-indigo-700"
                        >
                          {selectedPrompt.version}
                        </Badge>
                      </div>
                      <p className="mt-0.5 font-mono text-xs text-zinc-500">
                        Template ID: {selectedPrompt.id}
                      </p>
                    </div>
                    <p className="text-xs text-zinc-500">
                      Last saved by {selectedPrompt.updatedBy} on{" "}
                      {formatDate(selectedPrompt.updatedAt)}
                    </p>
                  </div>

                  <div>
                    <label
                      htmlFor="system-prompt-textarea"
                      className="mb-1.5 block text-xs font-medium text-zinc-700"
                    >
                      System Prompt Instructions
                    </label>
                    <textarea
                      id="system-prompt-textarea"
                      rows={8}
                      value={draftSystemPrompt}
                      disabled={!canWrite}
                      onChange={(e) => setDraftSystemPrompt(e.target.value)}
                      className="w-full rounded-lg border border-zinc-200 bg-zinc-50/50 p-3 font-mono text-xs leading-relaxed text-zinc-900 focus:border-indigo-600 focus:bg-white focus:ring-1 focus:ring-indigo-600 focus:outline-none disabled:cursor-not-allowed disabled:opacity-75"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <div>
                      <label
                        htmlFor="prompt-temperature"
                        className="mb-1 block text-xs font-medium text-zinc-700"
                      >
                        Temperature (0.0 – 1.0)
                      </label>
                      <Input
                        id="prompt-temperature"
                        type="number"
                        step="0.05"
                        min={0}
                        max={1}
                        disabled={!canWrite}
                        value={draftTemperature}
                        onChange={(e) => setDraftTemperature(e.target.value)}
                        className="h-9 font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="prompt-max-tokens"
                        className="mb-1 block text-xs font-medium text-zinc-700"
                      >
                        Max Tokens (100 – 4096)
                      </label>
                      <Input
                        id="prompt-max-tokens"
                        type="number"
                        min={100}
                        max={4096}
                        disabled={!canWrite}
                        value={draftMaxTokens}
                        onChange={(e) => setDraftMaxTokens(e.target.value)}
                        className="h-9 font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="prompt-version-note"
                        className="mb-1 block text-xs font-medium text-zinc-700"
                      >
                        Changelog Note (optional)
                      </label>
                      <Input
                        id="prompt-version-note"
                        disabled={!canWrite}
                        value={draftVersionNote}
                        onChange={(e) => setDraftVersionNote(e.target.value)}
                        placeholder="e.g. Tightened stock check"
                        className="h-9 text-xs"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3 border-t border-zinc-100 pt-4">
                    <p className="text-xs text-zinc-500">
                      {canWrite
                        ? "Saving bumps version and writes an entry to /admin/audit-logs."
                        : "Super Admin access required to publish prompt versions."}
                    </p>
                    <Button
                      type="submit"
                      disabled={!canWrite}
                      className="gap-1.5 bg-indigo-600 text-white hover:bg-indigo-700"
                    >
                      <Save className="size-4" />
                      <span>Save New Version</span>
                    </Button>
                  </div>
                </form>

                {/* Compact Version History */}
                <div className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
                  <div className="mb-3 flex items-center gap-2">
                    <History className="size-4 text-zinc-500" />
                    <h3 className="text-sm font-semibold text-zinc-900">
                      Version History ({selectedPrompt.history.length})
                    </h3>
                  </div>
                  {selectedPrompt.history.length === 0 ? (
                    <p className="text-xs text-zinc-500">
                      No archived prompt versions recorded yet.
                    </p>
                  ) : (
                    <div className="divide-y divide-zinc-100">
                      {selectedPrompt.history.map((snap) => (
                        <div
                          key={`${snap.version}-${snap.updatedAt}`}
                          className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge
                                variant="outline"
                                className="border-zinc-200 bg-zinc-50 font-mono text-[11px] text-zinc-800"
                              >
                                {snap.version}
                              </Badge>
                              <span className="text-xs font-medium text-zinc-900">
                                {snap.note || "Archived version"}
                              </span>
                            </div>
                            <p className="mt-1 font-mono text-[11px] text-zinc-500">
                              temp={snap.temperature} · maxTokens={snap.maxTokens}{" "}
                              · {formatDate(snap.updatedAt)} by {snap.updatedBy}
                            </p>
                          </div>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={!canWrite}
                            onClick={() => handleRestoreVersion(snap.version)}
                            className="h-8 shrink-0 gap-1.5 border-zinc-200 text-xs text-zinc-700"
                          >
                            <RotateCcw className="size-3.5" />
                            <span>Restore</span>
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : null}
          </div>
        </TabsContent>

        {/* Tab 3: Guardrails & Config */}
        <TabsContent value="guardrails">
          <form
            onSubmit={handleSaveAiConfig}
            className="space-y-6 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm"
          >
            <div className="flex items-start justify-between gap-4 border-b border-zinc-100 pb-4">
              <div>
                <div className="flex items-center gap-2">
                  <ShieldCheck className="size-5 text-indigo-600" />
                  <h2 className="text-base font-semibold text-zinc-900">
                    Guardrails, Budget & Storefront Capabilities
                  </h2>
                </div>
                <p className="mt-1 text-xs text-zinc-600">
                  Configure safety controls, token budgets, and allowed tool
                  flows for the ShopMate Storefront AI Assistant.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="flex items-center justify-between gap-4 rounded-lg border border-zinc-200 p-4">
                <div>
                  <p className="text-sm font-medium text-zinc-900">
                    Storefront AI Assistant Enabled
                  </p>
                  <p className="text-xs text-zinc-500">
                    Controls launcher visibility across Storefront pages
                  </p>
                </div>
                <Switch
                  aria-label="Storefront AI Assistant Enabled"
                  disabled={!canWrite}
                  checked={draftSettings.assistantEnabled}
                  onCheckedChange={(checked) =>
                    setDraftSettings((prev) => ({
                      ...prev,
                      assistantEnabled: checked,
                    }))
                  }
                />
              </div>

              <div className="flex items-center justify-between gap-4 rounded-lg border border-zinc-200 p-4">
                <div>
                  <p className="text-sm font-medium text-zinc-900">
                    PII Redaction
                  </p>
                  <p className="text-xs text-zinc-500">
                    Masks emails, phone numbers, and card digits in logs
                  </p>
                </div>
                <Switch
                  aria-label="PII Redaction"
                  disabled={!canWrite}
                  checked={draftSettings.piiRedactionEnabled}
                  onCheckedChange={(checked) =>
                    setDraftSettings((prev) => ({
                      ...prev,
                      piiRedactionEnabled: checked,
                    }))
                  }
                />
              </div>

              <div className="flex items-center justify-between gap-4 rounded-lg border border-zinc-200 p-4">
                <div>
                  <p className="text-sm font-medium text-zinc-900">
                    Order Lookup Tool
                  </p>
                  <p className="text-xs text-zinc-500">
                    Allows verified customer & guest tracking via SM-XXXXXX + email
                  </p>
                </div>
                <Switch
                  aria-label="Order Lookup Tool"
                  disabled={!canWrite}
                  checked={draftSettings.allowOrderLookup}
                  onCheckedChange={(checked) =>
                    setDraftSettings((prev) => ({
                      ...prev,
                      allowOrderLookup: checked,
                    }))
                  }
                />
              </div>

              <div className="flex items-center justify-between gap-4 rounded-lg border border-zinc-200 p-4">
                <div>
                  <p className="text-sm font-medium text-zinc-900">
                    Human Ticket Handoff
                  </p>
                  <p className="text-xs text-zinc-500">
                    Permits chat transcript escalation into /admin/tickets
                  </p>
                </div>
                <Switch
                  aria-label="Human Ticket Handoff"
                  disabled={!canWrite}
                  checked={draftSettings.allowHumanHandoff}
                  onCheckedChange={(checked) =>
                    setDraftSettings((prev) => ({
                      ...prev,
                      allowHumanHandoff: checked,
                    }))
                  }
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="ai-model-name"
                  className="mb-1.5 block text-xs font-medium text-zinc-700"
                >
                  Active Model Identifier
                </label>
                <Input
                  id="ai-model-name"
                  disabled={!canWrite}
                  value={draftSettings.modelName}
                  onChange={(e) =>
                    setDraftSettings((prev) => ({
                      ...prev,
                      modelName: e.target.value,
                    }))
                  }
                  className="h-9 font-mono text-xs"
                />
              </div>

              <div>
                <label
                  htmlFor="ai-daily-budget"
                  className="mb-1.5 block text-xs font-medium text-zinc-700"
                >
                  Daily Token Budget
                </label>
                <Input
                  id="ai-daily-budget"
                  type="number"
                  min={10000}
                  step={5000}
                  disabled={!canWrite}
                  value={draftSettings.dailyTokenBudget}
                  onChange={(e) =>
                    setDraftSettings((prev) => ({
                      ...prev,
                      dailyTokenBudget: Number(e.target.value) || 0,
                    }))
                  }
                  className="h-9 font-mono text-xs"
                />
              </div>

              <div>
                <label
                  htmlFor="ai-max-tools"
                  className="mb-1.5 block text-xs font-medium text-zinc-700"
                >
                  Max Tool Calls / Turn
                </label>
                <Input
                  id="ai-max-tools"
                  type="number"
                  min={1}
                  max={10}
                  disabled={!canWrite}
                  value={draftSettings.maxToolCallsPerTurn}
                  onChange={(e) =>
                    setDraftSettings((prev) => ({
                      ...prev,
                      maxToolCallsPerTurn: Number(e.target.value) || 1,
                    }))
                  }
                  className="h-9 font-mono text-xs"
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-zinc-100 pt-4">
              <p className="text-xs text-zinc-500">
                {canWrite
                  ? "Saving updates ShopMate Storefront immediately and writes an audit record."
                  : "Super Admin access required to modify AI guardrails and budgets."}
              </p>
              <Button
                type="submit"
                disabled={!canWrite}
                className="gap-1.5 bg-indigo-600 text-white hover:bg-indigo-700"
              >
                <Save className="size-4" />
                <span>Save AI Configuration</span>
              </Button>
            </div>
          </form>
        </TabsContent>
      </Tabs>
    </div>
  );
}
