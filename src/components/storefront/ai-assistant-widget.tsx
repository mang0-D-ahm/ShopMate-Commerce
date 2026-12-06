"use client";

import { cn } from "cn";
import {
  AlertTriangle,
  ArrowUpRight,
  Bot,
  ChevronDown,
  ChevronUp,
  Headset,
  Package,
  RotateCcw,
  Send,
  ShoppingCart,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  TicketCheck,
  Wrench,
  X,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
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
import { useAi, type AiUserType } from "@/context/ai-context";
import { useAuth } from "@/context/auth-context";
import { setLiveVariantStock, useCart } from "@/context/cart-context";
import { useCatalog } from "@/context/catalog-context";
import { useContent } from "@/context/content-context";
import { useInventory } from "@/context/inventory-context";
import { useOrders } from "@/context/orders-context";
import { useTickets } from "@/context/tickets-context";
import {
  type AiOrderSnapshot,
  type AiPolicyLink,
  type AiProductRecommendation,
  type AiToolExecution,
  runAiAssistantTurn,
} from "@/lib/ai-assistant-engine";
import {
  ApiError,
  apiPost,
  getErrorMessage,
  IS_API_MODE,
} from "@/lib/api-client";
import { formatDate, formatMoney } from "@/lib/format";
import type { Product, ProductVariant, SupportTicket } from "@/types/commerce";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  backendMessageId?: string;
  feedbackRating?: "up" | "down";
  toolsUsed?: AiToolExecution[];
  recommendedProducts?: AiProductRecommendation[];
  orderSnapshot?: AiOrderSnapshot;
  policyLinks?: AiPolicyLink[];
  suggestHandoff?: boolean;
  ticketCreated?: {
    id: string;
    ticketNumber: string;
    subject: string;
    isSignedInCustomer: boolean;
  };
}

const STARTER_CHIPS = [
  "Best sellers under $150",
  "Track an order",
  "30-day return policy",
  "Talk to human support",
];

function createSessionId(): string {
  return `sess-sf-${Math.floor(1000 + Math.random() * 9000)}`;
}

function inferTicketCategory(
  messages: ChatMessage[]
): SupportTicket["category"] {
  const joined = messages
    .map((m) => m.text)
    .join(" ")
    .toLowerCase();
  if (/\b(return|rma|refund|exchange)\b/.test(joined)) return "return";
  if (/\b(ship|carrier|tracking|delivery|package|stuck)\b/.test(joined)) {
    return "shipping";
  }
  if (/\b(sm-\d+|order)\b/.test(joined)) return "order";
  if (/\b(account|password|login|address)\b/.test(joined)) return "account";
  return "product";
}

function extractLatestOrderNumber(messages: ChatMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (msg.orderSnapshot?.orderNumber) {
      return msg.orderSnapshot.orderNumber;
    }
    const match = /\b(SM-\d{4,8})\b/i.exec(msg.text);
    if (match) return match[1].toUpperCase();
  }
  return "";
}

function formatTranscriptForTicket(
  messages: ChatMessage[],
  note: string
): string {
  const lines = [
    "--- Storefront AI Assistant Transcript ---",
    ...messages.slice(-10).map((msg) => {
      const speaker = msg.role === "user" ? "Customer" : "ShopMate AI";
      return `[${speaker}] ${msg.text}`;
    }),
  ];
  if (note.trim()) {
    lines.push("", `Customer Note: ${note.trim()}`);
  }
  return lines.join("\n");
}

function ToolsUsedStrip({ tools }: { tools: AiToolExecution[] }) {
  const [expanded, setExpanded] = React.useState(false);
  if (tools.length === 0) return null;

  return (
    <div className="mt-2 rounded-lg border border-zinc-200/80 bg-white px-2.5 py-1.5">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="flex w-full items-center justify-between gap-2 text-left text-[11px] font-medium text-zinc-600 hover:text-zinc-900"
      >
        <span className="inline-flex flex-wrap items-center gap-1.5">
          <Wrench className="size-3 text-indigo-600" />
          <span>Tools used:</span>
          {tools.map((t) => (
            <code
              key={t.tool}
              className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[10px] text-zinc-800"
            >
              {t.tool}
            </code>
          ))}
        </span>
        {expanded ? (
          <ChevronUp className="size-3.5 shrink-0 text-zinc-400" />
        ) : (
          <ChevronDown className="size-3.5 shrink-0 text-zinc-400" />
        )}
      </button>
      {expanded ? (
        <ul className="mt-1.5 space-y-1 border-t border-zinc-100 pt-1.5 text-[11px] text-zinc-600">
          {tools.map((t) => (
            <li key={t.tool} className="leading-snug">
              <span className="font-mono text-[10px] font-semibold text-zinc-800">
                {t.tool}
              </span>
              : {t.summary}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function AiAssistantWidget() {
  const { isHydrated, settings, usageLogs, recordInteraction } = useAi();
  const { currentUser } = useAuth();
  const { products, categories, brands } = useCatalog();
  const { inventoryLevels } = useInventory();
  const { orders, shipments } = useOrders();
  const { cmsPages, faqs } = useContent();
  const { addItem } = useCart();
  const { createTicket, reloadTickets } = useTickets();

  const [isOpen, setIsOpen] = React.useState(false);
  const [messages, setMessages] = React.useState<ChatMessage[]>([]);
  const [inputValue, setInputValue] = React.useState("");
  const [isThinking, setIsThinking] = React.useState(false);
  const [conversationId, setConversationId] = React.useState<string | null>(null);
  const [unavailableBanner, setUnavailableBanner] = React.useState<string | null>(
    null
  );

  // Inline Handoff Panel State
  const [handoffOpen, setHandoffOpen] = React.useState(false);
  const [handoffName, setHandoffName] = React.useState("");
  const [handoffEmail, setHandoffEmail] = React.useState("");
  const [handoffSubject, setHandoffSubject] = React.useState("");
  const [handoffCategory, setHandoffCategory] =
    React.useState<SupportTicket["category"]>("order");
  const [handoffOrderNumber, setHandoffOrderNumber] = React.useState("");
  const [handoffNote, setHandoffNote] = React.useState("");
  const [handoffError, setHandoffError] = React.useState<string | null>(null);

  const scrollEndRef = React.useRef<HTMLDivElement | null>(null);
  const replyTimerRef = React.useRef<number | null>(null);
  const sessionIdRef = React.useRef<string>("");
  const messageSeqRef = React.useRef<number>(0);

  const getActiveSessionId = React.useCallback(() => {
    if (!sessionIdRef.current) {
      sessionIdRef.current = createSessionId();
    }
    return sessionIdRef.current;
  }, []);

  React.useEffect(() => {
    return () => {
      if (replyTimerRef.current !== null) {
        window.clearTimeout(replyTimerRef.current);
      }
    };
  }, []);

  React.useEffect(() => {
    if (isOpen) {
      scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, isThinking, handoffOpen, isOpen]);

  const userType: AiUserType =
    currentUser?.userType === "staff"
      ? "staff"
      : currentUser?.userType === "customer"
        ? "customer"
        : "guest";

  const isSignedInCustomer = currentUser?.userType === "customer";

  const openHandoffForm = React.useCallback(() => {
    if (!settings.allowHumanHandoff) {
      toast.error("Human ticket escalation is currently paused by admins.");
      return;
    }
    const lastUserMessage = [...messages]
      .reverse()
      .find((m) => m.role === "user")?.text;
    setHandoffName(isSignedInCustomer ? currentUser.fullName : "");
    setHandoffEmail(isSignedInCustomer ? currentUser.email : "");
    setHandoffSubject(
      lastUserMessage
        ? `AI Assistant Help: ${lastUserMessage.slice(0, 60)}`
        : "Storefront Assistance Request"
    );
    setHandoffCategory(inferTicketCategory(messages));
    setHandoffOrderNumber(extractLatestOrderNumber(messages));
    setHandoffNote("");
    setHandoffError(null);
    setHandoffOpen(true);
  }, [
    settings.allowHumanHandoff,
    messages,
    isSignedInCustomer,
    currentUser,
  ]);

  const handleResetChat = () => {
    if (replyTimerRef.current !== null) {
      window.clearTimeout(replyTimerRef.current);
      replyTimerRef.current = null;
    }
    setIsThinking(false);
    setMessages([]);
    setConversationId(null);
    setUnavailableBanner(null);
    setHandoffOpen(false);
    setHandoffError(null);
    sessionIdRef.current = createSessionId();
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
        { realm: "customer" }
      );
      toast.success("Thanks for your feedback");
    } catch {
      // Non-blocking
    }
  };

  const sendMessage = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || isThinking) return;
    setUnavailableBanner(null);

    const activeSessionId = getActiveSessionId();
    messageSeqRef.current += 1;
    const userMsg: ChatMessage = {
      id: `msg-u-${messageSeqRef.current}`,
      role: "user",
      text: trimmed,
    };

    const priorHistory = messages.map((m) => ({
      role: m.role,
      text: m.text,
    }));

    const todayPrefix = new Date().toISOString().slice(0, 10);
    const dailyTokensUsed = usageLogs
      .filter((log) => log.timestamp.startsWith(todayPrefix))
      .reduce((sum, log) => sum + log.promptTokens + log.completionTokens, 0);

    setMessages((prev) => [...prev, userMsg]);
    setInputValue("");
    setIsThinking(true);

    if (IS_API_MODE) {
      try {
        const res = await apiPost<{
          conversationId: string;
          messageId: string;
          replyText: string;
          intent: string;
          toolsUsed: AiToolExecution[];
          recommendedProducts: Array<{
            productId: string;
            variantId: string;
            slug: string;
            sku: string;
            name: string;
            variantTitle: string;
            priceCents: number;
            compareAtCents?: number | null;
            availableStock: number;
            imageUrl: string;
            ratingAvg: number;
            ratingCount: number;
          }>;
          orderSnapshot?: AiOrderSnapshot | null;
          policyLinks?: AiPolicyLink[];
          suggestHandoff?: boolean;
          status: string;
          promptTokens: number;
          completionTokens: number;
          latencyMs: number;
          estimatedCostCents: number;
        }>(
          "/v1/ai/storefront/chat",
          {
            message: trimmed,
            conversationId,
            history: priorHistory,
          },
          { realm: "customer" }
        );

        setConversationId(res.conversationId);
        const mappedRecs: AiProductRecommendation[] = (
          res.recommendedProducts ?? []
        ).map((card) => {
          setLiveVariantStock(card.variantId, card.availableStock);
          const matchedProd = products.find((p) => p.id === card.productId);
          const variantObj: ProductVariant = matchedProd?.variants.find(
            (v) => v.id === card.variantId
          ) ?? {
            id: card.variantId,
            productId: card.productId,
            sku: card.sku,
            title: card.variantTitle,
            priceCents: card.priceCents,
            compareAtCents: card.compareAtCents ?? undefined,
            weightGrams: 0,
            options: {},
            isDefault: true,
          };
          const productObj: Product = matchedProd ?? {
            id: card.productId,
            categoryId: "",
            brandId: "",
            slug: card.slug,
            name: card.name,
            shortDesc: "",
            description: "",
            specs: {},
            status: "active",
            ratingAvg: card.ratingAvg,
            ratingCount: card.ratingCount,
            tags: [],
            images: card.imageUrl
              ? [
                  {
                    id: `img-${card.productId}`,
                    url: card.imageUrl,
                    alt: card.name,
                    sortOrder: 1,
                    isPrimary: true,
                  },
                ]
              : [],
            variants: [variantObj],
            isFeatured: false,
            isBestSeller: false,
            isNewArrival: false,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };
          return {
            product: productObj,
            variant: variantObj,
            availableStock: card.availableStock,
            priceCents: card.priceCents,
            imageUrl: card.imageUrl,
          };
        });

        messageSeqRef.current += 1;
        setMessages((prev) => [
          ...prev,
          {
            id: `msg-a-${messageSeqRef.current}`,
            role: "assistant",
            text: res.replyText,
            backendMessageId: res.messageId,
            toolsUsed: res.toolsUsed,
            recommendedProducts: mappedRecs,
            orderSnapshot: res.orderSnapshot ?? undefined,
            policyLinks: res.policyLinks,
            suggestHandoff: res.suggestHandoff,
          },
        ]);
        const normalizedIntent = (
          ["product_search", "order_status", "policy_faq", "return_help", "handoff", "guardrail_blocked"].includes(res.intent)
            ? res.intent
            : "policy_faq"
        ) as
          | "product_search"
          | "order_status"
          | "policy_faq"
          | "return_help"
          | "handoff"
          | "guardrail_blocked";
        const normalizedStatus = (
          res.status === "blocked_guardrail" || res.status === "rate_limited"
            ? res.status
            : res.status === "budget_exceeded" || res.status === "disabled"
              ? "rate_limited"
              : "success"
        ) as "success" | "blocked_guardrail" | "rate_limited";

        recordInteraction({
          sessionId: activeSessionId,
          userType,
          intent: normalizedIntent,
          toolsUsed: (res.toolsUsed ?? []).map((t) => t.tool),
          promptTokens: res.promptTokens ?? 0,
          completionTokens: res.completionTokens ?? 0,
          latencyMs: res.latencyMs ?? 0,
          estimatedCostCents: res.estimatedCostCents ?? 0,
          handedOff: false,
          status: normalizedStatus,
          queryPreview: trimmed.slice(0, 100),
        });
      } catch (err) {
        if (err instanceof ApiError && err.status === 503) {
          setUnavailableBanner(
            "Assistant unavailable — browse or contact support."
          );
        } else {
          const msgText = getErrorMessage(
            err,
            "Unable to reach ShopMate AI right now."
          );
          messageSeqRef.current += 1;
          setMessages((prev) => [
            ...prev,
            {
              id: `msg-a-${messageSeqRef.current}`,
              role: "assistant",
              text: msgText,
              suggestHandoff: true,
            },
          ]);
        }
      } finally {
        setIsThinking(false);
      }
      return;
    }

    if (replyTimerRef.current !== null) {
      window.clearTimeout(replyTimerRef.current);
    }

    replyTimerRef.current = window.setTimeout(() => {
      const response = runAiAssistantTurn({
        message: trimmed,
        conversationHistory: priorHistory,
        sessionId: activeSessionId,
        products,
        categories,
        brands,
        inventoryLevels,
        orders,
        shipments,
        cmsPages,
        faqs,
        currentUser,
        aiSettings: settings,
        dailyTokensUsed,
      });

      messageSeqRef.current += 1;
      const assistantMsg: ChatMessage = {
        id: `msg-a-${messageSeqRef.current}`,
        role: "assistant",
        text: response.replyText,
        toolsUsed: response.toolsUsed,
        recommendedProducts: response.recommendedProducts,
        orderSnapshot: response.orderSnapshot,
        policyLinks: response.policyLinks,
        suggestHandoff: response.suggestHandoff,
      };

      setMessages((prev) => [...prev, assistantMsg]);
      setIsThinking(false);

      recordInteraction({
        sessionId: activeSessionId,
        userType,
        intent: response.intent,
        toolsUsed: response.toolsUsed.map((t) => t.tool),
        promptTokens: response.promptTokens,
        completionTokens: response.completionTokens,
        latencyMs: response.latencyMs,
        estimatedCostCents: response.estimatedCostCents,
        handedOff: false,
        status: response.status,
        queryPreview: response.sanitizedQueryPreview,
      });
    }, 340);
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    void sendMessage(inputValue);
  };

  const handleProductAddToCart = async (rec: AiProductRecommendation) => {
    const result = await addItem({
      productId: rec.product.id,
      productSlug: rec.product.slug,
      variantId: rec.variant.id,
      sku: rec.variant.sku,
      productName: rec.product.name,
      variantTitle: rec.variant.title,
      imageUrl: rec.imageUrl,
      unitPriceCents: rec.priceCents,
      quantity: 1,
    });
    if (result.added && !result.clamped) {
      toast.success(`Added ${rec.product.name} to cart`, {
        description: `${rec.variant.title} · ${formatMoney(rec.priceCents)}`,
      });
    }
  };

  const handleSubmitHandoff = async (event: React.FormEvent) => {
    event.preventDefault();
    setHandoffError(null);

    const effectiveName = isSignedInCustomer
      ? currentUser.fullName
      : handoffName.trim() || "Guest Shopper";
    const effectiveEmail = isSignedInCustomer
      ? currentUser.email
      : handoffEmail.trim();

    if (!effectiveEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(effectiveEmail)) {
      setHandoffError("Please enter a valid email address for support updates.");
      return;
    }

    const subject = handoffSubject.trim();
    if (!subject) {
      setHandoffError("Please enter a brief ticket subject.");
      return;
    }

    const transcript = formatTranscriptForTicket(messages, handoffNote);

    let ticketIdentity: {
      id: string;
      ticketNumber: string;
      subject: string;
    };

    if (IS_API_MODE) {
      try {
        const res = await apiPost<{
          ticketId: string;
          ticketNumber: string;
        }>(
          "/v1/ai/handoff",
          {
            conversationId,
            subject,
            category: handoffCategory,
            customerName: effectiveName,
            customerEmail: effectiveEmail,
            orderNumber: handoffOrderNumber.trim() || null,
            note: handoffNote.trim(),
            transcript,
          },
          { realm: "customer" }
        );
        ticketIdentity = {
          id: res.ticketId,
          ticketNumber: res.ticketNumber,
          subject,
        };
        void reloadTickets();
      } catch (err) {
        setHandoffError(
          getErrorMessage(err, "Unable to escalate to human support.")
        );
        return;
      }
    } else {
      const created = await createTicket({
        subject,
        category: handoffCategory,
        message: transcript,
        orderNumber: handoffOrderNumber.trim() || undefined,
        customerId: isSignedInCustomer ? currentUser.id : "guest",
        customerName: effectiveName,
        customerEmail: effectiveEmail,
        aiHandoff: true,
      });

      if (!created.ok) {
        setHandoffError(created.error);
        return;
      }
      ticketIdentity = {
        id: created.ticket.id,
        ticketNumber: created.ticket.ticketNumber,
        subject: created.ticket.subject,
      };
    }

    recordInteraction({
      sessionId: getActiveSessionId(),
      userType,
      intent: "handoff",
      toolsUsed: ["create_support_ticket"],
      promptTokens: 290,
      completionTokens: 130,
      latencyMs: 310,
      estimatedCostCents: 1,
      handedOff: true,
      status: "success",
      queryPreview: `Escalated ticket ${ticketIdentity.ticketNumber}: ${subject.slice(0, 75)}`,
    });

    messageSeqRef.current += 1;
    const ticketMsgId = `msg-ticket-${messageSeqRef.current}`;
    setMessages((prev) => [
      ...prev,
      {
        id: ticketMsgId,
        role: "assistant",
        text: `Support ticket ${ticketIdentity.ticketNumber} has been created with your chat transcript and routed to our Support Inbox.`,
        toolsUsed: [
          {
            tool: "create_support_ticket",
            summary: `Created ${ticketIdentity.ticketNumber} (aiHandoff=true)`,
          },
        ],
        ticketCreated: {
          id: ticketIdentity.id,
          ticketNumber: ticketIdentity.ticketNumber,
          subject: ticketIdentity.subject,
          isSignedInCustomer: Boolean(isSignedInCustomer),
        },
      },
    ]);

    setHandoffOpen(false);
    toast.success(`Support ticket ${ticketIdentity.ticketNumber} created`, {
      description: "Full AI chat context attached for our support team.",
    });
  };

  if (!isHydrated || !settings.assistantEnabled) {
    return null;
  }

  return (
    <>
      {/* Floating AI Launcher docked cleanly above bottom-6 QuickCart */}
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-label={isOpen ? "Close ShopMate AI Assistant" : "Open ShopMate AI Assistant"}
        className={cn(
          "fixed right-4 bottom-20 z-40 inline-flex items-center gap-2 rounded-full border px-4 py-2.5 text-sm font-medium shadow-md transition-all hover:-translate-y-0.5 hover:shadow-lg focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:outline-none sm:right-6",
          isOpen
            ? "border-indigo-700 bg-indigo-600 text-white"
            : "border-indigo-200 bg-white text-zinc-900 hover:border-indigo-300"
        )}
      >
        <span
          className={cn(
            "inline-flex size-5 items-center justify-center rounded-full",
            isOpen ? "bg-white/20 text-white" : "bg-indigo-50 text-indigo-600"
          )}
        >
          <Sparkles className="size-3.5" />
        </span>
        <span>Ask ShopMate AI</span>
      </button>

      {/* Interactive Chat Panel */}
      {isOpen ? (
        <section
          aria-label="ShopMate AI Shopping Assistant"
          className="fixed right-4 bottom-34 z-50 flex h-[480px] max-h-[calc(100dvh-10rem)] w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-xl sm:right-6 sm:h-[540px] sm:w-[410px]"
        >
          {/* Header */}
          <header className="flex items-center justify-between gap-2 border-b border-zinc-200 bg-zinc-50/80 px-4 py-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-white">
                <Bot className="size-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-sm font-semibold text-zinc-900">
                    ShopMate AI
                  </span>
                  <Badge
                    variant="outline"
                    className="border-indigo-200 bg-indigo-50 px-1.5 py-0 text-[10px] font-medium text-indigo-700"
                  >
                    Tool-Grounded
                  </Badge>
                </div>
                <p className="truncate font-mono text-[10px] text-zinc-500">
                  {settings.modelName}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              {settings.allowHumanHandoff ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={openHandoffForm}
                  className="h-7 gap-1 border-zinc-200 bg-white px-2 text-xs text-zinc-700 hover:border-indigo-200 hover:text-indigo-700"
                >
                  <Headset className="size-3.5" />
                  <span className="hidden sm:inline">Escalate to Human</span>
                  <span className="sm:hidden">Human</span>
                </Button>
              ) : null}
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                onClick={handleResetChat}
                aria-label="Reset chat"
                title="Reset chat"
                className="size-7 text-zinc-500 hover:text-zinc-900"
              >
                <RotateCcw className="size-3.5" />
              </Button>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                onClick={() => setIsOpen(false)}
                aria-label="Close AI assistant"
                className="size-7 text-zinc-500 hover:text-zinc-900"
              >
                <X className="size-4" />
              </Button>
            </div>
          </header>

          {/* Conversation Stream */}
          <div className="flex-1 space-y-3.5 overflow-y-auto px-4 py-4">
            {unavailableBanner ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"
              >
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-700" />
                <div className="space-y-1">
                  <p className="font-medium">{unavailableBanner}</p>
                  <div className="flex flex-wrap gap-2">
                    <Link
                      href="/search"
                      onClick={() => setIsOpen(false)}
                      className="font-semibold text-indigo-700 hover:underline"
                    >
                      Browse Catalog
                    </Link>
                    <span>·</span>
                    <button
                      type="button"
                      onClick={openHandoffForm}
                      className="font-semibold text-indigo-700 hover:underline"
                    >
                      Contact Support
                    </button>
                  </div>
                </div>
              </div>
            ) : null}

            {messages.length === 0 ? (
              <div className="space-y-4">
                <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3.5 text-sm text-zinc-800">
                  <p className="font-medium text-zinc-900">
                    {isSignedInCustomer
                      ? `Hi ${currentUser.fullName.split(" ")[0]} — how can I help today?`
                      : "Hi there — welcome to ShopMate AI."}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-zinc-600">
                    I check live catalog inventory, verify order tracking with
                    strict privacy controls, answer shipping & 30-day return
                    questions, and escalate directly to human support.
                  </p>
                </div>

                <div>
                  <p className="mb-2 text-[11px] font-medium tracking-wider text-zinc-500 uppercase">
                    Try asking
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {STARTER_CHIPS.map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        onClick={() => sendMessage(chip)}
                        className="rounded-full border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700"
                      >
                        {chip}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : null}

            {messages.map((msg) => {
              if (msg.role === "user") {
                return (
                  <div key={msg.id} className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-indigo-600 px-3.5 py-2.5 text-sm text-white shadow-xs">
                      <p className="whitespace-pre-wrap">{msg.text}</p>
                    </div>
                  </div>
                );
              }

              return (
                <div key={msg.id} className="flex justify-start">
                  <div className="w-full max-w-[94%] rounded-2xl rounded-bl-sm border border-zinc-200 bg-zinc-50 p-3 text-sm text-zinc-900">
                    <p className="whitespace-pre-wrap leading-relaxed">
                      {msg.text}
                    </p>

                    {/* Collapsible Tools Used Strip */}
                    {msg.toolsUsed && msg.toolsUsed.length > 0 ? (
                      <ToolsUsedStrip tools={msg.toolsUsed} />
                    ) : null}

                    {/* Recommended Product Cards */}
                    {msg.recommendedProducts &&
                    msg.recommendedProducts.length > 0 ? (
                      <div className="mt-2.5 space-y-2">
                        {msg.recommendedProducts.map((rec) => (
                          <div
                            key={rec.variant.id}
                            className="flex items-center gap-2.5 rounded-xl border border-zinc-200 bg-white p-2"
                          >
                            <Link
                              href={`/p/${rec.product.slug}`}
                              className="relative size-13 shrink-0 overflow-hidden rounded-lg border border-zinc-200 bg-zinc-50"
                            >
                              {rec.imageUrl ? (
                                <Image
                                  src={rec.imageUrl}
                                  alt={rec.product.name}
                                  fill
                                  sizes="52px"
                                  className="object-cover"
                                />
                              ) : (
                                <div className="flex h-full items-center justify-center text-zinc-400">
                                  <Package className="size-4" />
                                </div>
                              )}
                            </Link>
                            <div className="min-w-0 flex-1">
                              <Link
                                href={`/p/${rec.product.slug}`}
                                className="block truncate text-xs font-semibold text-zinc-900 hover:text-indigo-600"
                              >
                                {rec.product.name}
                              </Link>
                              <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                                <span className="font-mono text-xs font-semibold text-zinc-900">
                                  {formatMoney(rec.priceCents)}
                                </span>
                                <span
                                  className={cn(
                                    "rounded-full border px-1.5 py-0 text-[10px] font-medium",
                                    rec.availableStock > 0
                                      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                      : "border-rose-200 bg-rose-50 text-rose-700"
                                  )}
                                >
                                  {rec.availableStock > 0
                                    ? `${rec.availableStock} in stock`
                                    : "Out of stock"}
                                </span>
                              </div>
                            </div>
                            <Button
                              type="button"
                              size="sm"
                              disabled={rec.availableStock <= 0}
                              onClick={() => handleProductAddToCart(rec)}
                              className="h-8 shrink-0 gap-1 bg-indigo-600 px-2.5 text-xs text-white hover:bg-indigo-700"
                            >
                              <ShoppingCart className="size-3" />
                              <span>Add</span>
                            </Button>
                          </div>
                        ))}
                      </div>
                    ) : null}

                    {/* Inline Order Status Card */}
                    {msg.orderSnapshot ? (
                      <div className="mt-2.5 rounded-xl border border-zinc-200 bg-white p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono text-xs font-semibold text-zinc-900">
                            {msg.orderSnapshot.orderNumber}
                          </span>
                          <div className="flex flex-wrap items-center gap-1">
                            <StatusBadge status={msg.orderSnapshot.status} />
                            <StatusBadge
                              status={msg.orderSnapshot.fulfillmentStatus}
                            />
                          </div>
                        </div>
                        <p className="mt-1.5 text-xs text-zinc-600">
                          Placed {formatDate(msg.orderSnapshot.createdAt)} · Total{" "}
                          <span className="font-mono font-medium text-zinc-900">
                            {formatMoney(msg.orderSnapshot.totalCents)}
                          </span>
                        </p>
                        {msg.orderSnapshot.latestShipment ? (
                          <div className="mt-2 rounded-lg border border-zinc-100 bg-zinc-50 px-2.5 py-2 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-1">
                              <span className="font-medium text-zinc-800">
                                {msg.orderSnapshot.latestShipment.carrier} ·{" "}
                                <span className="font-mono">
                                  {msg.orderSnapshot.latestShipment.trackingNumber}
                                </span>
                              </span>
                              <StatusBadge
                                status={msg.orderSnapshot.latestShipment.status}
                              />
                            </div>
                            {msg.orderSnapshot.latestShipment.latestEvent ? (
                              <p className="mt-1 text-[11px] text-zinc-600">
                                {msg.orderSnapshot.latestShipment.latestEvent}
                              </p>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    ) : null}

                    {/* Created Support Ticket Card */}
                    {msg.ticketCreated ? (
                      <div className="mt-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs">
                        <div className="flex items-center gap-1.5 font-semibold text-emerald-900">
                          <TicketCheck className="size-4 text-emerald-700" />
                          <span>Ticket Escalated:</span>
                          <span className="font-mono">
                            {msg.ticketCreated.ticketNumber}
                          </span>
                        </div>
                        <p className="mt-1 text-emerald-800">
                          {msg.ticketCreated.subject}
                        </p>
                        {msg.ticketCreated.isSignedInCustomer ? (
                          <Link
                            href={`/account/tickets/${msg.ticketCreated.id}`}
                            className="mt-2 inline-flex items-center gap-1 font-medium text-indigo-700 hover:underline"
                          >
                            <span>Open in Customer Tickets</span>
                            <ArrowUpRight className="size-3.5" />
                          </Link>
                        ) : (
                          <p className="mt-1.5 text-[11px] text-emerald-800">
                            Our support specialists will reply to the email you
                            provided.
                          </p>
                        )}
                      </div>
                    ) : null}

                    {/* Clickable Policy / Action Links */}
                    {msg.policyLinks && msg.policyLinks.length > 0 ? (
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {msg.policyLinks.map((link) => (
                          <Link
                            key={link.href}
                            href={link.href}
                            className="inline-flex items-center gap-1 rounded-full border border-zinc-200 bg-white px-2.5 py-1 text-[11px] font-medium text-indigo-700 transition-colors hover:border-indigo-200 hover:bg-indigo-50"
                          >
                            <span>{link.label}</span>
                            <ArrowUpRight className="size-3" />
                          </Link>
                        ))}
                      </div>
                    ) : null}

                    {/* Suggest Handoff CTA */}
                    {msg.suggestHandoff && settings.allowHumanHandoff ? (
                      <div className="mt-2.5">
                        <Button
                          type="button"
                          size="sm"
                          onClick={openHandoffForm}
                          className="h-8 gap-1.5 bg-indigo-600 text-xs text-white hover:bg-indigo-700"
                        >
                          <Headset className="size-3.5" />
                          <span>Open Human Support Ticket</span>
                        </Button>
                      </div>
                    ) : null}

                    {/* Assistant Turn Feedback */}
                    {msg.backendMessageId ? (
                      <div className="mt-2 flex items-center justify-end gap-1 border-t border-zinc-200/70 pt-1.5">
                        <button
                          type="button"
                          aria-label="Helpful response"
                          onClick={() =>
                            void handleFeedback(
                              msg.id,
                              msg.backendMessageId!,
                              "up"
                            )
                          }
                          className={cn(
                            "rounded p-1 transition-colors",
                            msg.feedbackRating === "up"
                              ? "bg-emerald-100 text-emerald-700"
                              : "text-zinc-400 hover:bg-zinc-200 hover:text-zinc-700"
                          )}
                        >
                          <ThumbsUp className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label="Unhelpful response"
                          onClick={() =>
                            void handleFeedback(
                              msg.id,
                              msg.backendMessageId!,
                              "down"
                            )
                          }
                          className={cn(
                            "rounded p-1 transition-colors",
                            msg.feedbackRating === "down"
                              ? "bg-rose-100 text-rose-700"
                              : "text-zinc-400 hover:bg-zinc-200 hover:text-zinc-700"
                          )}
                        >
                          <ThumbsDown className="size-3.5" />
                        </button>
                      </div>
                    ) : null}
                  </div>
                </div>
              );
            })}

            {isThinking ? (
              <div className="flex justify-start">
                <div className="inline-flex items-center gap-2 rounded-2xl rounded-bl-sm border border-zinc-200 bg-zinc-50 px-3.5 py-2 text-xs text-zinc-600">
                  <span className="flex gap-1">
                    <span className="size-1.5 animate-pulse rounded-full bg-indigo-500" />
                    <span className="size-1.5 animate-pulse rounded-full bg-indigo-500 [animation-delay:150ms]" />
                    <span className="size-1.5 animate-pulse rounded-full bg-indigo-500 [animation-delay:300ms]" />
                  </span>
                  <span>Checking tools...</span>
                </div>
              </div>
            ) : null}

            {/* Inline Human Support Handoff Form */}
            {handoffOpen ? (
              <form
                onSubmit={handleSubmitHandoff}
                className="space-y-2.5 rounded-xl border border-indigo-200 bg-indigo-50/50 p-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-900">
                    <Headset className="size-3.5 text-indigo-600" />
                    <span>Escalate to Support Inbox</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setHandoffOpen(false)}
                    className="text-xs text-zinc-500 hover:text-zinc-900"
                  >
                    Cancel
                  </button>
                </div>

                {isSignedInCustomer ? (
                  <p className="text-[11px] text-zinc-600">
                    Filing as{" "}
                    <strong className="font-medium text-zinc-900">
                      {currentUser.fullName}
                    </strong>{" "}
                    ({currentUser.email})
                  </p>
                ) : (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <Input
                      value={handoffName}
                      onChange={(e) => setHandoffName(e.target.value)}
                      placeholder="Your name"
                      className="h-8 bg-white text-xs"
                    />
                    <Input
                      type="email"
                      value={handoffEmail}
                      onChange={(e) => setHandoffEmail(e.target.value)}
                      placeholder="Email *"
                      required
                      className="h-8 bg-white text-xs"
                    />
                  </div>
                )}

                <Input
                  value={handoffSubject}
                  onChange={(e) => setHandoffSubject(e.target.value)}
                  placeholder="Subject *"
                  required
                  className="h-8 bg-white text-xs"
                />

                <div className="grid grid-cols-2 gap-2">
                  <Select
                    value={handoffCategory}
                    onValueChange={(val) =>
                      setHandoffCategory(val as SupportTicket["category"])
                    }
                  >
                    <SelectTrigger className="h-8 bg-white text-xs">
                      <SelectValue placeholder="Category" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="order">Order</SelectItem>
                      <SelectItem value="shipping">Shipping</SelectItem>
                      <SelectItem value="return">Return / RMA</SelectItem>
                      <SelectItem value="product">Product</SelectItem>
                      <SelectItem value="account">Account</SelectItem>
                    </SelectContent>
                  </Select>
                  <Input
                    value={handoffOrderNumber}
                    onChange={(e) => setHandoffOrderNumber(e.target.value)}
                    placeholder="Order # (optional)"
                    className="h-8 bg-white font-mono text-xs"
                  />
                </div>

                <Input
                  value={handoffNote}
                  onChange={(e) => setHandoffNote(e.target.value)}
                  placeholder="Optional note (chat transcript attaches automatically)"
                  className="h-8 bg-white text-xs"
                />

                {handoffError ? (
                  <p className="text-xs font-medium text-rose-600">
                    {handoffError}
                  </p>
                ) : null}

                <Button
                  type="submit"
                  size="sm"
                  className="h-8 w-full bg-indigo-600 text-xs text-white hover:bg-indigo-700"
                >
                  Create Support Ticket with Transcript
                </Button>
              </form>
            ) : null}

            <div ref={scrollEndRef} />
          </div>

          {/* Input Bar */}
          <form
            onSubmit={handleSubmit}
            className="flex items-center gap-2 border-t border-zinc-200 bg-white px-3 py-2.5"
          >
            <Input
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder="Ask about gear, stock, SM-100245, returns..."
              disabled={isThinking}
              className="h-9 flex-1 text-sm"
            />
            <Button
              type="submit"
              size="icon-sm"
              disabled={!inputValue.trim() || isThinking}
              aria-label="Send message"
              className="size-9 shrink-0 bg-indigo-600 text-white hover:bg-indigo-700"
            >
              <Send className="size-4" />
            </Button>
          </form>
        </section>
      ) : null}
    </>
  );
}
