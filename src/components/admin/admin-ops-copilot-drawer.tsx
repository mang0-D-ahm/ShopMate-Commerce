"use client";

import { cn } from "cn";
import {
  AlertTriangle,
  Bot,
  Copy,
  FileText,
  RotateCcw,
  Send,
  Sparkles,
  Star,
  ThumbsDown,
  ThumbsUp,
  Wrench,
} from "lucide-react";
import * as React from "react";
import { toast } from "sonner";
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
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAi } from "@/context/ai-context";
import { useCatalog } from "@/context/catalog-context";
import { useInventory } from "@/context/inventory-context";
import { useOrders } from "@/context/orders-context";
import { useReturns } from "@/context/returns-context";
import type { AiToolExecution } from "@/lib/ai-assistant-engine";
import {
  ApiError,
  apiPost,
  getErrorMessage,
  IS_API_MODE,
} from "@/lib/api-client";

interface OpsChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  backendMessageId?: string;
  feedbackRating?: "up" | "down";
  toolsUsed?: AiToolExecution[];
}

interface GeneratedCopyResult {
  title: string;
  shortDesc: string;
  description: string;
  seoTitle: string;
  seoDescription: string;
  tags: string[];
}

interface ReviewSummaryResult {
  productId: string;
  productName: string;
  approvedReviewCount: number;
  averageRating: number;
  summary: string;
  highlights: string[];
  concerns: string[];
}

interface ReturnTriageResult {
  rmaNumber: string;
  orderNumber: string;
  currentStatus: string;
  eligibleWithinWindow: boolean;
  recommendedOutcome: string;
  rationale: string;
  suggestedNote: string;
}

const OPS_STARTERS = [
  "Which SKUs are low on stock?",
  "Summarize pending orders & fulfillment queue",
  "List open RMA return requests",
];

export function AdminOpsCopilotDrawer() {
  const { settings } = useAi();
  const { products } = useCatalog();
  const { inventoryLevels } = useInventory();
  const { orders } = useOrders();
  const { returns } = useReturns();

  const [open, setOpen] = React.useState(false);
  const [messages, setMessages] = React.useState<OpsChatMessage[]>([]);
  const [inputValue, setInputValue] = React.useState("");
  const [isSending, setIsSending] = React.useState(false);
  const [conversationId, setConversationId] = React.useState<string | null>(null);
  const [unavailableBanner, setUnavailableBanner] = React.useState<string | null>(
    null
  );

  // Copilot Tool States
  const [selectedProductId, setSelectedProductId] = React.useState<string>("");
  const [selectedTone, setSelectedTone] = React.useState<
    "editorial" | "technical" | "concise"
  >("editorial");
  const [copyResult, setCopyResult] = React.useState<GeneratedCopyResult | null>(
    null
  );
  const [reviewSummary, setReviewSummary] =
    React.useState<ReviewSummaryResult | null>(null);
  const [selectedRma, setSelectedRma] = React.useState<string>("");
  const [triageResult, setTriageResult] =
    React.useState<ReturnTriageResult | null>(null);
  const [toolBusy, setToolBusy] = React.useState(false);

  const activeProdId = selectedProductId || products[0]?.id || "";
  const activeRma = selectedRma || returns[0]?.rmaNumber || "";
  const seqRef = React.useRef(0);
  const scrollRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    if (open) {
      scrollRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, isSending, open]);

  if (!settings.assistantEnabled) {
    return null;
  }

  const handleSendChat = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || isSending) return;
    setUnavailableBanner(null);

    seqRef.current += 1;
    const userMsg: OpsChatMessage = {
      id: `ops-u-${seqRef.current}`,
      role: "user",
      text: trimmed,
    };
    const priorHistory = messages.map((m) => ({ role: m.role, text: m.text }));
    setMessages((prev) => [...prev, userMsg]);
    setInputValue("");
    setIsSending(true);

    if (IS_API_MODE) {
      try {
        const res = await apiPost<{
          conversationId: string;
          messageId: string;
          replyText: string;
          toolsUsed: AiToolExecution[];
        }>(
          "/v1/ai/admin/chat",
          { message: trimmed, conversationId, history: priorHistory },
          { realm: "admin" }
        );
        setConversationId(res.conversationId);
        setMessages((prev) => [
          ...prev,
          {
            id: `ops-a-${res.messageId}`,
            role: "assistant",
            text: res.replyText,
            backendMessageId: res.messageId,
            toolsUsed: res.toolsUsed,
          },
        ]);
      } catch (err) {
        if (err instanceof ApiError && err.status === 503) {
          setUnavailableBanner(
            "Assistant unavailable — browse or contact support."
          );
        } else {
          toast.error(getErrorMessage(err, "Ops Copilot request failed."));
        }
      } finally {
        setIsSending(false);
      }
      return;
    }

    // Local mock summary fallback when NEXT_PUBLIC_DATA_MODE=mock
    window.setTimeout(() => {
      const lowStock = inventoryLevels.filter(
        (l) => Math.max(0, l.onHand - l.reserved) <= l.reorderPoint
      ).length;
      const pendingOrders = orders.filter(
        (o) => o.status === "pending" || o.status === "confirmed"
      ).length;
      const openReturns = returns.filter((r) => r.status === "requested").length;

      seqRef.current += 1;
      const assistantSeq = seqRef.current;
      setMessages((prev) => [
        ...prev,
        {
          id: `ops-a-${assistantSeq}`,
          role: "assistant",
          text: `Operational snapshot: ${lowStock} SKU-warehouse rows at/below reorder point, ${pendingOrders} pending/confirmed orders awaiting processing, and ${openReturns} newly requested RMAs.`,
          toolsUsed: [
            {
              tool: "admin_ops_snapshot",
              summary: "Aggregated inventory, orders, and RMAs",
            },
          ],
        },
      ]);
      setIsSending(false);
    }, 240);
  };

  const handleFeedback = async (
    msgId: string,
    backendMessageId: string,
    rating: "up" | "down"
  ) => {
    setMessages((prev) =>
      prev.map((m) => (m.id === msgId ? { ...m, feedbackRating: rating } : m))
    );
    if (!IS_API_MODE || !conversationId) return;
    try {
      await apiPost(
        "/v1/ai/feedback",
        { conversationId, messageId: backendMessageId, rating },
        { realm: "admin" }
      );
      toast.success("Feedback recorded");
    } catch {
      // Ignore non-critical errors
    }
  };

  const handleGenerateCopy = async () => {
    if (!activeProdId || toolBusy) return;
    setToolBusy(true);
    setUnavailableBanner(null);
    const prod = products.find((p) => p.id === activeProdId);
    if (!IS_API_MODE && prod) {
      setCopyResult({
        title: prod.name,
        shortDesc: prod.shortDesc,
        description: prod.description,
        seoTitle: `${prod.name} | ShopMate`,
        seoDescription: prod.shortDesc,
        tags: prod.tags,
      });
      setToolBusy(false);
      return;
    }
    try {
      const res = await apiPost<GeneratedCopyResult>(
        "/v1/ai/admin/generate/product-copy",
        { productId: activeProdId, tone: selectedTone },
        { realm: "admin" }
      );
      setCopyResult(res);
    } catch (err) {
      if (err instanceof ApiError && err.status === 503) {
        setUnavailableBanner("Assistant unavailable — browse or contact support.");
      } else {
        toast.error(getErrorMessage(err, "Unable to generate product copy."));
      }
    } finally {
      setToolBusy(false);
    }
  };

  const handleSummarizeReviews = async () => {
    if (!activeProdId || toolBusy) return;
    setToolBusy(true);
    setUnavailableBanner(null);
    const prod = products.find((p) => p.id === activeProdId);
    if (!IS_API_MODE && prod) {
      setReviewSummary({
        productId: prod.id,
        productName: prod.name,
        approvedReviewCount: prod.ratingCount,
        averageRating: prod.ratingAvg,
        summary: `Customers rate ${prod.name} ${prod.ratingAvg.toFixed(1)}/5 across ${prod.ratingCount} reviews.`,
        highlights: ["Solid build quality", "Matches product specs"],
        concerns: ["None flagged in current mock snapshot"],
      });
      setToolBusy(false);
      return;
    }
    try {
      const res = await apiPost<ReviewSummaryResult>(
        "/v1/ai/admin/summarize/reviews",
        { productId: activeProdId },
        { realm: "admin" }
      );
      setReviewSummary(res);
    } catch (err) {
      if (err instanceof ApiError && err.status === 503) {
        setUnavailableBanner("Assistant unavailable — browse or contact support.");
      } else {
        toast.error(getErrorMessage(err, "Unable to summarize reviews."));
      }
    } finally {
      setToolBusy(false);
    }
  };

  const handleTriageReturn = async () => {
    if (!activeRma || toolBusy) return;
    setToolBusy(true);
    setUnavailableBanner(null);
    const rma = returns.find((r) => r.rmaNumber === activeRma);
    if (!IS_API_MODE && rma) {
      setTriageResult({
        rmaNumber: rma.rmaNumber,
        orderNumber: rma.orderNumber,
        currentStatus: rma.status,
        eligibleWithinWindow: true,
        recommendedOutcome:
          rma.preferredResolution === "exchange"
            ? "approve_exchange"
            : "request_inspection",
        rationale: `Reason: ${rma.reason}. Preferred resolution: ${rma.preferredResolution ?? "refund"}.`,
        suggestedNote: `Triaged ${rma.rmaNumber}: proceed with standard 30-day warehouse inspection.`,
      });
      setToolBusy(false);
      return;
    }
    try {
      const res = await apiPost<ReturnTriageResult>(
        `/v1/ai/admin/triage/return/${encodeURIComponent(activeRma)}`,
        {},
        { realm: "admin" }
      );
      setTriageResult(res);
    } catch (err) {
      if (err instanceof ApiError && err.status === 503) {
        setUnavailableBanner("Assistant unavailable — browse or contact support.");
      } else {
        toast.error(getErrorMessage(err, "Unable to triage return."));
      }
    } finally {
      setToolBusy(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 gap-1.5 border-indigo-200 bg-indigo-50/70 px-2.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100"
        >
          <Sparkles className="size-3.5" />
          <span className="hidden sm:inline">Ops Copilot</span>
        </Button>
      </SheetTrigger>
      <SheetContent
        side="right"
        className="flex w-full flex-col bg-white p-0 sm:max-w-lg"
      >
        <SheetHeader className="border-b border-zinc-200 px-5 py-4 text-left">
          <div className="flex items-center justify-between gap-2 pr-6">
            <div className="flex items-center gap-2">
              <span className="inline-flex size-8 items-center justify-center rounded-lg bg-indigo-600 text-white">
                <Bot className="size-4" />
              </span>
              <div>
                <SheetTitle className="text-sm font-semibold text-zinc-900">
                  Admin Ops Copilot
                </SheetTitle>
                <SheetDescription className="text-[11px] text-zinc-500">
                  RBAC-scoped inventory, orders, catalog &amp; RMA tools
                </SheetDescription>
              </div>
            </div>
            {messages.length > 0 ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setMessages([]);
                  setConversationId(null);
                  setUnavailableBanner(null);
                }}
                className="h-7 gap-1 px-2 text-[11px] text-zinc-500"
              >
                <RotateCcw className="size-3" />
                <span>Reset</span>
              </Button>
            ) : null}
          </div>
        </SheetHeader>

        {unavailableBanner ? (
          <div
            role="alert"
            className="mx-4 mt-3 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"
          >
            <AlertTriangle className="size-4 shrink-0 text-amber-700" />
            <span>{unavailableBanner}</span>
          </div>
        ) : null}

        <Tabs defaultValue="chat" className="flex min-h-0 flex-1 flex-col">
          <div className="border-b border-zinc-200 px-5 py-2">
            <TabsList className="grid h-8 w-full grid-cols-2 bg-zinc-100 p-0.5">
              <TabsTrigger value="chat" className="text-xs">
                Ops Chat
              </TabsTrigger>
              <TabsTrigger value="tools" className="text-xs">
                Copilot Tools
              </TabsTrigger>
            </TabsList>
          </div>

          <TabsContent
            value="chat"
            className="mt-0 flex min-h-0 flex-1 flex-col"
          >
            <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
              {messages.length === 0 ? (
                <div className="space-y-3">
                  <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3.5 text-xs text-zinc-600">
                    Ask operational questions across inventory stock alerts,
                    pending fulfillment orders, and RMA queues. All queries obey
                    your staff RBAC permissions.
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {OPS_STARTERS.map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => void handleSendChat(q)}
                        className="rounded-full border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              {messages.map((msg) =>
                msg.role === "user" ? (
                  <div key={msg.id} className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-indigo-600 px-3.5 py-2 text-sm text-white">
                      <p className="whitespace-pre-wrap">{msg.text}</p>
                    </div>
                  </div>
                ) : (
                  <div key={msg.id} className="flex justify-start">
                    <div className="w-full space-y-2 rounded-2xl rounded-bl-sm border border-zinc-200 bg-zinc-50 p-3.5 text-sm text-zinc-900">
                      <p className="whitespace-pre-wrap leading-relaxed">
                        {msg.text}
                      </p>
                      {msg.toolsUsed && msg.toolsUsed.length > 0 ? (
                        <div className="flex flex-wrap items-center gap-1">
                          <Wrench className="size-3 text-indigo-600" />
                          {msg.toolsUsed.map((t) => (
                            <Badge
                              key={t.tool}
                              variant="outline"
                              className="border-zinc-200 bg-white font-mono text-[10px]"
                            >
                              {t.tool}
                            </Badge>
                          ))}
                        </div>
                      ) : null}
                      {msg.backendMessageId ? (
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            aria-label="Helpful"
                            onClick={() =>
                              void handleFeedback(
                                msg.id,
                                msg.backendMessageId!,
                                "up"
                              )
                            }
                            className={cn(
                              "rounded p-1",
                              msg.feedbackRating === "up"
                                ? "bg-emerald-100 text-emerald-700"
                                : "text-zinc-400 hover:text-zinc-700"
                            )}
                          >
                            <ThumbsUp className="size-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label="Unhelpful"
                            onClick={() =>
                              void handleFeedback(
                                msg.id,
                                msg.backendMessageId!,
                                "down"
                              )
                            }
                            className={cn(
                              "rounded p-1",
                              msg.feedbackRating === "down"
                                ? "bg-rose-100 text-rose-700"
                                : "text-zinc-400 hover:text-zinc-700"
                            )}
                          >
                            <ThumbsDown className="size-3.5" />
                          </button>
                        </div>
                      ) : null}
                    </div>
                  </div>
                )
              )}

              {isSending ? (
                <div className="rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-500">
                  Running RBAC-scoped operational query...
                </div>
              ) : null}
              <div ref={scrollRef} />
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSendChat(inputValue);
              }}
              className="border-t border-zinc-200 bg-white px-4 py-3"
            >
              <div className="flex items-center gap-2">
                <Input
                  value={inputValue}
                  onChange={(e) => setInputValue(e.target.value)}
                  placeholder="Ask Ops Copilot..."
                  disabled={isSending}
                  className="h-9 bg-zinc-50 text-sm focus-visible:bg-white"
                />
                <Button
                  type="submit"
                  size="icon"
                  disabled={!inputValue.trim() || isSending}
                  aria-label="Send ops message"
                  className="size-9 shrink-0 bg-indigo-600 text-white hover:bg-indigo-700"
                >
                  <Send className="size-4" />
                </Button>
              </div>
            </form>
          </TabsContent>

          <TabsContent
            value="tools"
            className="mt-0 flex-1 space-y-5 overflow-y-auto px-5 py-4"
          >
            {/* Catalog Product Selector for Copy & Reviews */}
            <div className="space-y-2.5 rounded-xl border border-zinc-200 bg-zinc-50 p-3.5">
              <p className="text-xs font-semibold text-zinc-900">
                Catalog Tools (Copy &amp; Review Digest)
              </p>
              <Select value={activeProdId} onValueChange={setSelectedProductId}>
                <SelectTrigger className="h-9 bg-white text-xs">
                  <SelectValue placeholder="Choose catalog product" />
                </SelectTrigger>
                <SelectContent>
                  {products.slice(0, 30).map((p) => (
                    <SelectItem key={p.id} value={p.id} className="text-xs">
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <div className="flex flex-wrap gap-2">
                <Select
                  value={selectedTone}
                  onValueChange={(v) =>
                    setSelectedTone(v as "editorial" | "technical" | "concise")
                  }
                >
                  <SelectTrigger className="h-8 w-32 bg-white text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="editorial">Editorial</SelectItem>
                    <SelectItem value="technical">Technical</SelectItem>
                    <SelectItem value="concise">Concise</SelectItem>
                  </SelectContent>
                </Select>
                <Button
                  type="button"
                  size="sm"
                  disabled={toolBusy || !activeProdId}
                  onClick={() => void handleGenerateCopy()}
                  className="h-8 gap-1 bg-indigo-600 text-xs text-white hover:bg-indigo-700"
                >
                  <FileText className="size-3.5" />
                  <span>Draft Copy</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={toolBusy || !activeProdId}
                  onClick={() => void handleSummarizeReviews()}
                  className="h-8 gap-1 bg-white text-xs"
                >
                  <Star className="size-3.5 text-amber-500" />
                  <span>Summarize Reviews</span>
                </Button>
              </div>

              {copyResult ? (
                <div className="space-y-1.5 rounded-lg border border-zinc-200 bg-white p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-zinc-900">
                      {copyResult.seoTitle}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(
                          `${copyResult.shortDesc}\n\n${copyResult.description}`
                        );
                        toast.success("Product copy copied to clipboard");
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600 hover:underline"
                    >
                      <Copy className="size-3" />
                      <span>Copy</span>
                    </button>
                  </div>
                  <p className="text-zinc-600">{copyResult.shortDesc}</p>
                  <p className="text-[11px] text-zinc-500">
                    {copyResult.description}
                  </p>
                </div>
              ) : null}

              {reviewSummary ? (
                <div className="space-y-1.5 rounded-lg border border-zinc-200 bg-white p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-zinc-900">
                      {reviewSummary.productName}
                    </span>
                    <Badge variant="outline" className="font-mono text-[10px]">
                      {reviewSummary.averageRating.toFixed(1)}★ (
                      {reviewSummary.approvedReviewCount})
                    </Badge>
                  </div>
                  <p className="text-zinc-600">{reviewSummary.summary}</p>
                  {reviewSummary.highlights.length > 0 ? (
                    <p className="text-[11px] text-emerald-700">
                      Highlights: {reviewSummary.highlights.join(" · ")}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>

            {/* RMA Return Triage */}
            <div className="space-y-2.5 rounded-xl border border-zinc-200 bg-zinc-50 p-3.5">
              <p className="text-xs font-semibold text-zinc-900">
                RMA Return Triage
              </p>
              <div className="flex gap-2">
                <Select value={activeRma} onValueChange={setSelectedRma}>
                  <SelectTrigger className="h-8 flex-1 bg-white text-xs">
                    <SelectValue placeholder="Select RMA" />
                  </SelectTrigger>
                  <SelectContent>
                    {returns.slice(0, 25).map((r) => (
                      <SelectItem
                        key={r.id}
                        value={r.rmaNumber}
                        className="font-mono text-xs"
                      >
                        {r.rmaNumber} ({r.orderNumber})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  type="button"
                  size="sm"
                  disabled={toolBusy || !activeRma}
                  onClick={() => void handleTriageReturn()}
                  className="h-8 bg-indigo-600 text-xs text-white hover:bg-indigo-700"
                >
                  Triage
                </Button>
              </div>
              {triageResult ? (
                <div className="space-y-1.5 rounded-lg border border-zinc-200 bg-white p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-semibold text-zinc-900">
                      {triageResult.rmaNumber}
                    </span>
                    <StatusBadge status={triageResult.currentStatus} />
                  </div>
                  <p className="font-medium text-indigo-700">
                    Recommended:{" "}
                    <span className="font-mono">
                      {triageResult.recommendedOutcome}
                    </span>
                  </p>
                  <p className="text-zinc-600">{triageResult.rationale}</p>
                  <p className="rounded bg-zinc-50 px-2 py-1 text-[11px] text-zinc-500">
                    {triageResult.suggestedNote}
                  </p>
                </div>
              ) : null}
            </div>
          </TabsContent>
        </Tabs>
      </SheetContent>
    </Sheet>
  );
}
