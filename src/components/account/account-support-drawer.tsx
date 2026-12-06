"use client";

import { cn } from "cn";
import {
  AlertTriangle,
  ArrowUpRight,
  Bot,
  CheckCircle2,
  Headset,
  RotateCcw,
  Send,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Wrench,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";
import { toast } from "sonner";
import { StatusBadge } from "@/components/shared/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { useAi } from "@/context/ai-context";
import { useAuth } from "@/context/auth-context";
import { useOrders } from "@/context/orders-context";
import { useReturns } from "@/context/returns-context";
import { useTickets } from "@/context/tickets-context";
import type { AiOrderSnapshot, AiToolExecution } from "@/lib/ai-assistant-engine";
import {
  ApiError,
  apiPost,
  getErrorMessage,
  IS_API_MODE,
} from "@/lib/api-client";
import { canCustomerCancelOrder } from "@/lib/commerce-rules";
import { formatDate, formatMoney } from "@/lib/format";

interface ProposedAction {
  type: "cancel_order" | "start_return" | "escalate_ticket";
  label: string;
  targetId: string;
  payload?: Record<string, unknown>;
}

interface AccountChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  backendMessageId?: string;
  feedbackRating?: "up" | "down";
  toolsUsed?: AiToolExecution[];
  orderSnapshot?: AiOrderSnapshot | null;
  proposedActions?: ProposedAction[];
  executedActions?: string[];
}

interface BackendAccountChatResponse {
  conversationId: string;
  messageId: string;
  replyText: string;
  intent: string;
  toolsUsed: AiToolExecution[];
  orderSnapshot: AiOrderSnapshot | null;
  proposedActions: ProposedAction[];
}

const STARTER_PROMPTS = [
  "Where is my latest order?",
  "Can I cancel an eligible order?",
  "How do I start a return?",
  "Escalate to human support",
];

export function AccountSupportDrawer() {
  const router = useRouter();
  const { settings } = useAi();
  const { currentUser } = useAuth();
  const { orders, cancelOrder, getShipmentsForOrder } = useOrders();
  const { returns } = useReturns();
  const { createTicket, reloadTickets } = useTickets();

  const [open, setOpen] = React.useState(false);
  const [messages, setMessages] = React.useState<AccountChatMessage[]>([]);
  const [inputValue, setInputValue] = React.useState("");
  const [isSending, setIsSending] = React.useState(false);
  const [conversationId, setConversationId] = React.useState<string | null>(null);
  const [unavailableBanner, setUnavailableBanner] = React.useState<string | null>(
    null
  );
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

  const handleReset = () => {
    setMessages([]);
    setConversationId(null);
    setUnavailableBanner(null);
  };

    const runMockFallbackTurn = (text: string): AccountChatMessage => {
      seqRef.current += 1;
      const msgSeq = seqRef.current;
      const lower = text.toLowerCase();
    const latestOrder = orders[0];
    const proposedActions: ProposedAction[] = [];
    const toolsUsed: AiToolExecution[] = [
      {
        tool: "lookup_customer_account",
        summary: `Checked ${orders.length} order(s) and ${returns.length} return(s)`,
      },
    ];

    let orderSnapshot: AiOrderSnapshot | null = null;
    if (latestOrder) {
      const shp = getShipmentsForOrder(latestOrder.id)[0];
      orderSnapshot = {
        orderNumber: latestOrder.orderNumber,
        status: latestOrder.status,
        paymentStatus: latestOrder.paymentStatus,
        fulfillmentStatus: latestOrder.fulfillmentStatus,
        totalCents: latestOrder.totalCents,
        createdAt: latestOrder.createdAt,
        latestShipment: shp
          ? {
              carrier: shp.carrier,
              trackingNumber: shp.trackingNumber,
              status: shp.status,
              estimatedDeliveryAt: shp.estimatedDeliveryAt,
            }
          : undefined,
      };
      if (canCustomerCancelOrder(latestOrder.status)) {
        proposedActions.push({
          type: "cancel_order",
          label: `Confirm Cancel ${latestOrder.orderNumber}`,
          targetId: latestOrder.orderNumber,
        });
      }
      if (latestOrder.status === "delivered") {
        proposedActions.push({
          type: "start_return",
          label: `Start Return for ${latestOrder.orderNumber}`,
          targetId: latestOrder.orderNumber,
        });
      }
    }

    if (lower.includes("escalate") || lower.includes("human") || lower.includes("support")) {
      proposedActions.push({
        type: "escalate_ticket",
        label: "Open Support Ticket with Transcript",
        targetId: latestOrder?.orderNumber ?? "account",
      });
    }

    const replyText = latestOrder
      ? `Your latest order ${latestOrder.orderNumber} is currently "${latestOrder.status}" (${formatMoney(latestOrder.totalCents)}). You can confirm any suggested action below or ask about another order.`
      : "No orders were found on your account yet. You can still escalate directly to human support below.";

    return {
      id: `acct-a-${msgSeq}`,
      role: "assistant",
      text: replyText,
      toolsUsed,
      orderSnapshot,
      proposedActions,
    };
  };

  const handleSend = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || isSending) return;
    setUnavailableBanner(null);

    seqRef.current += 1;
    const userMsg: AccountChatMessage = {
      id: `acct-u-${seqRef.current}`,
      role: "user",
      text: trimmed,
    };
    const priorHistory = messages.map((m) => ({ role: m.role, text: m.text }));
    setMessages((prev) => [...prev, userMsg]);
    setInputValue("");
    setIsSending(true);

    if (IS_API_MODE) {
      try {
        const res = await apiPost<BackendAccountChatResponse>(
          "/v1/ai/account/chat",
          {
            message: trimmed,
            conversationId,
            history: priorHistory,
          },
          { realm: "customer" }
        );
        setConversationId(res.conversationId);
        setMessages((prev) => [
          ...prev,
          {
            id: `acct-a-${res.messageId}`,
            role: "assistant",
            text: res.replyText,
            backendMessageId: res.messageId,
            toolsUsed: res.toolsUsed,
            orderSnapshot: res.orderSnapshot,
            proposedActions: res.proposedActions,
          },
        ]);
      } catch (err) {
        if (err instanceof ApiError && err.status === 503) {
          setUnavailableBanner(
            "Assistant unavailable — browse or contact support."
          );
        } else {
          toast.error(getErrorMessage(err, "Unable to reach Support Agent."));
        }
      } finally {
        setIsSending(false);
      }
      return;
    }

    window.setTimeout(() => {
      const assistantMsg = runMockFallbackTurn(trimmed);
      setMessages((prev) => [...prev, assistantMsg]);
      setIsSending(false);
    }, 250);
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
        {
          conversationId,
          messageId: backendMessageId,
          rating,
        },
        { realm: "customer" }
      );
      toast.success("Thanks for your feedback");
    } catch {
      // Non-blocking
    }
  };

  const handleExecuteAction = async (
    msgId: string,
    action: ProposedAction
  ) => {
    if (action.type === "cancel_order") {
      const res = await cancelOrder(
        action.targetId,
        "Cancelled via Account Support Agent confirmation",
        currentUser?.fullName
      );
      if (res.ok) {
        toast.success(`Order ${action.targetId} cancelled`);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === msgId
              ? {
                  ...m,
                  executedActions: [
                    ...(m.executedActions ?? []),
                    action.targetId + action.type,
                  ],
                }
              : m
          )
        );
      } else {
        toast.error(res.error);
      }
      return;
    }

    if (action.type === "start_return") {
      setOpen(false);
      router.push("/account/returns");
      return;
    }

    if (action.type === "escalate_ticket") {
      const transcript = messages
        .map((m) => `[${m.role === "user" ? "Customer" : "Support AI"}] ${m.text}`)
        .join("\n");

      if (IS_API_MODE) {
        try {
          const handoff = await apiPost<{
            ticketId: string;
            ticketNumber: string;
          }>(
            "/v1/ai/handoff",
            {
              conversationId,
              subject: "Account Support Agent Escalation",
              category: "order",
              customerName: currentUser?.fullName,
              customerEmail: currentUser?.email,
              orderNumber:
                action.targetId !== "account" ? action.targetId : null,
              transcript,
            },
            { realm: "customer" }
          );
          await reloadTickets();
          toast.success(`Support ticket ${handoff.ticketNumber} created`);
          setMessages((prev) =>
            prev.map((m) =>
              m.id === msgId
                ? {
                    ...m,
                    executedActions: [
                      ...(m.executedActions ?? []),
                      action.targetId + action.type,
                    ],
                  }
                : m
            )
          );
        } catch (err) {
          toast.error(getErrorMessage(err, "Unable to create support ticket."));
        }
      } else {
        const res = await createTicket({
          subject: "Account Support Agent Escalation",
          category: "order",
          message: transcript || "Customer requested support follow-up.",
          orderNumber: action.targetId !== "account" ? action.targetId : undefined,
          aiHandoff: true,
        });
        if (res.ok) {
          toast.success(`Support ticket ${res.ticket.ticketNumber} created`);
        } else {
          toast.error(res.error);
        }
      }
    }
  };

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="gap-1.5 border-indigo-200 bg-indigo-50/70 text-xs font-medium text-indigo-700 hover:bg-indigo-100"
        >
          <Sparkles className="size-3.5" />
          <span>Support Agent</span>
        </Button>
      </SheetTrigger>
      <SheetContent
        side="right"
        className="flex w-full flex-col bg-white p-0 sm:max-w-md"
      >
        <SheetHeader className="border-b border-zinc-200 px-5 py-4 text-left">
          <div className="flex items-center justify-between gap-2 pr-6">
            <div className="flex items-center gap-2">
              <span className="inline-flex size-8 items-center justify-center rounded-lg bg-indigo-600 text-white">
                <Bot className="size-4" />
              </span>
              <div>
                <SheetTitle className="text-sm font-semibold text-zinc-900">
                  Account Support Agent
                </SheetTitle>
                <SheetDescription className="text-[11px] text-zinc-500">
                  Private to your orders, returns &amp; tickets
                </SheetDescription>
              </div>
            </div>
            {messages.length > 0 ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleReset}
                className="h-7 gap-1 px-2 text-[11px] text-zinc-500 hover:text-zinc-900"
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
            className="mx-4 mt-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900"
          >
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-700" />
            <div className="space-y-1">
              <p className="font-medium">{unavailableBanner}</p>
              <Link
                href="/account/tickets"
                onClick={() => setOpen(false)}
                className="inline-flex items-center gap-1 font-semibold text-indigo-700 hover:underline"
              >
                <span>Open Support Tickets</span>
                <ArrowUpRight className="size-3" />
              </Link>
            </div>
          </div>
        ) : null}

        <div className="flex-1 space-y-3.5 overflow-y-auto px-5 py-4">
          {messages.length === 0 ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3.5 text-xs leading-relaxed text-zinc-600">
                <p className="font-medium text-zinc-900">
                  Authenticated Account Copilot
                </p>
                <p className="mt-1">
                  Check your live shipment status, review eligible cancellations
                  or returns, and escalate with one click. Destructive actions
                  always require your confirmation.
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void handleSend(prompt)}
                    className="rounded-full border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {messages.map((msg) =>
            msg.role === "user" ? (
              <div key={msg.id} className="flex justify-end">
                <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-indigo-600 px-3.5 py-2.5 text-sm text-white">
                  <p className="whitespace-pre-wrap">{msg.text}</p>
                </div>
              </div>
            ) : (
              <div key={msg.id} className="flex justify-start">
                <div className="w-full max-w-[95%] space-y-2.5 rounded-2xl rounded-bl-sm border border-zinc-200 bg-zinc-50 p-3.5 text-sm text-zinc-900">
                  <p className="whitespace-pre-wrap leading-relaxed">
                    {msg.text}
                  </p>

                  {msg.toolsUsed && msg.toolsUsed.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-1 text-[10px] text-zinc-500">
                      <Wrench className="size-3 text-indigo-600" />
                      {msg.toolsUsed.map((t) => (
                        <Badge
                          key={t.tool}
                          variant="outline"
                          className="border-zinc-200 bg-white font-mono text-[10px] text-zinc-700"
                        >
                          {t.tool}
                        </Badge>
                      ))}
                    </div>
                  ) : null}

                  {msg.orderSnapshot ? (
                    <div className="rounded-xl border border-zinc-200 bg-white p-3 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-zinc-900">
                          {msg.orderSnapshot.orderNumber}
                        </span>
                        <StatusBadge status={msg.orderSnapshot.status} />
                      </div>
                      <p className="mt-1 text-zinc-600">
                        Placed {formatDate(msg.orderSnapshot.createdAt)} ·{" "}
                        <span className="font-mono font-medium text-zinc-900">
                          {formatMoney(msg.orderSnapshot.totalCents)}
                        </span>
                      </p>
                    </div>
                  ) : null}

                  {msg.proposedActions && msg.proposedActions.length > 0 ? (
                    <div className="space-y-1.5 border-t border-zinc-200/80 pt-2">
                      <p className="text-[10px] font-semibold tracking-wider text-zinc-500 uppercase">
                        Suggested Actions (Confirm to Execute)
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {msg.proposedActions.map((act) => {
                          const done = msg.executedActions?.includes(
                            act.targetId + act.type
                          );
                          return (
                            <Button
                              key={act.targetId + act.type}
                              type="button"
                              size="sm"
                              disabled={done}
                              variant={
                                act.type === "cancel_order"
                                  ? "destructive"
                                  : "outline"
                              }
                              onClick={() => void handleExecuteAction(msg.id, act)}
                              className="h-7 gap-1 text-[11px]"
                            >
                              {done ? (
                                <CheckCircle2 className="size-3" />
                              ) : act.type === "escalate_ticket" ? (
                                <Headset className="size-3" />
                              ) : null}
                              <span>{done ? "Completed" : act.label}</span>
                            </Button>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}

                  {msg.backendMessageId ? (
                    <div className="flex items-center justify-end gap-1 pt-0.5">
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
            )
          )}

          {isSending ? (
            <div className="rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-500">
              Checking account tools...
            </div>
          ) : null}
          <div ref={scrollRef} />
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSend(inputValue);
          }}
          className="border-t border-zinc-200 bg-white px-4 py-3"
        >
          <div className="flex items-center gap-2">
            <Input
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder="Ask about an order, return, or ticket..."
              disabled={isSending}
              className="h-9 bg-zinc-50 text-sm focus-visible:bg-white"
            />
            <Button
              type="submit"
              size="icon"
              disabled={!inputValue.trim() || isSending}
              aria-label="Send support message"
              className="size-9 shrink-0 bg-indigo-600 text-white hover:bg-indigo-700"
            >
              <Send className="size-4" />
            </Button>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
