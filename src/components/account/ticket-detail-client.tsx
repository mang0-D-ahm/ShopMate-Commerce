"use client";

import { cn } from "cn";
import {
  ArrowLeft,
  Bot,
  CheckCircle2,
  Headset,
  Lock,
  Send,
  User,
} from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { toast } from "sonner";
import { StatusBadge } from "@/components/shared/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { useAuth } from "@/context/auth-context";
import { useTickets } from "@/context/tickets-context";
import { formatDate, formatStatusLabel } from "@/lib/format";

interface TicketDetailClientProps {
  ticketId: string;
}

export function TicketDetailClient({ ticketId }: TicketDetailClientProps) {
  const { currentUser } = useAuth();
  const { getTicketById, addTicketMessage, resolveTicket } = useTickets();
  const [replyBody, setReplyBody] = React.useState("");

  const ticket = getTicketById(ticketId);

  if (!currentUser) return null;

  const belongsToCustomer =
    ticket &&
    (ticket.customerId === currentUser.id ||
      ticket.customerEmail.toLowerCase() === currentUser.email.toLowerCase());

  if (!ticket || !belongsToCustomer) {
    return (
      <div className="rounded-xl border border-zinc-200 bg-white p-12 text-center shadow-sm">
        <h1 className="text-xl font-semibold text-zinc-900">
          Ticket not found
        </h1>
        <p className="mx-auto mt-2 max-w-md text-sm text-zinc-600">
          We couldn&apos;t locate support ticket{" "}
          <span className="font-mono font-semibold text-zinc-900">
            {ticketId}
          </span>{" "}
          in your account.
        </p>
        <Button
          asChild
          variant="outline"
          className="mt-6 border-zinc-200 text-zinc-700"
        >
          <Link href="/account/tickets">
            <ArrowLeft className="size-4" />
            <span>Back to Support Tickets</span>
          </Link>
        </Button>
      </div>
    );
  }

  const visibleMessages = ticket.messages.filter((m) => !m.isInternal);
  const aiTranscriptMessages = visibleMessages.filter(
    (m) => m.senderRole === "ai_assistant"
  );
  const conversationMessages = visibleMessages.filter(
    (m) => m.senderRole !== "ai_assistant"
  );

  const canResolve =
    ticket.status !== "resolved" && ticket.status !== "closed";
  const isClosed = ticket.status === "closed";

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    const result = await addTicketMessage(ticket.id, replyBody);
    if (result.ok) {
      setReplyBody("");
      toast.success("Reply sent to ShopMate Support");
    } else {
      toast.error(result.error);
    }
  };

  const handleMarkResolved = async () => {
    const result = await resolveTicket(ticket.id);
    if (result.ok) {
      toast.success(`Ticket ${ticket.ticketNumber} marked as resolved`);
    } else {
      toast.error(result.error);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Breadcrumb + Title Header */}
      <div className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
        <Link
          href="/account/tickets"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 transition-colors hover:text-zinc-900"
        >
          <ArrowLeft className="size-3.5" />
          <span>Back to Support Tickets</span>
        </Link>

        <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="font-mono text-sm font-semibold text-indigo-600">
                {ticket.ticketNumber}
              </span>
              <StatusBadge status={ticket.status} />
              {ticket.aiHandoff ? (
                <Badge
                  variant="outline"
                  className="border-indigo-200 bg-indigo-50 text-xs font-medium text-indigo-700"
                >
                  <Bot className="size-3.5" />
                  <span>AI Handoff</span>
                </Badge>
              ) : null}
            </div>
            <h1 className="text-xl font-semibold tracking-tight text-zinc-900 sm:text-2xl">
              {ticket.subject}
            </h1>
          </div>

          {canResolve ? (
            <Button
              type="button"
              variant="outline"
              onClick={handleMarkResolved}
              className="border-zinc-200 text-zinc-700 hover:bg-zinc-50"
            >
              <CheckCircle2 className="size-4 text-emerald-600" />
              <span>Mark as Resolved</span>
            </Button>
          ) : null}
        </div>
      </div>

      {/* 2-Column Layout */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Conversation Thread (8 cols) */}
        <div className="space-y-6 lg:col-span-8">
          {/* AI Assistant Handoff Callout */}
          {ticket.aiHandoff ? (
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-5 shadow-xs">
              <div className="flex items-start gap-3">
                <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-indigo-200 bg-white text-indigo-600">
                  <Bot className="size-4" />
                </div>
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm font-semibold text-indigo-950">
                      Attached AI Assistant Transcript
                    </h2>
                    <span className="text-xs text-indigo-700">
                      Context shared with your human specialist
                    </span>
                  </div>
                  {aiTranscriptMessages.length > 0 ? (
                    <div className="space-y-2">
                      {aiTranscriptMessages.map((msg) => (
                        <p
                          key={msg.id}
                          className="text-sm leading-relaxed text-indigo-900/90"
                        >
                          {msg.body}
                        </p>
                      ))}
                    </div>
                  ) : (
                    <p className="text-sm text-indigo-900/90">
                      This conversation was escalated from ShopMate AI Concierge
                      with your order context attached.
                    </p>
                  )}
                </div>
              </div>
            </div>
          ) : null}

          {/* Messages Card */}
          <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm">
            <div className="border-b border-zinc-200 px-6 py-4">
              <h2 className="text-base font-semibold text-zinc-900">
                Conversation Thread
              </h2>
            </div>

            <div className="space-y-4 p-6">
              {conversationMessages.length === 0 ? (
                <p className="py-6 text-center text-sm text-zinc-500">
                  Your support specialist will post an update here shortly.
                </p>
              ) : (
                conversationMessages.map((msg) => {
                  const isCustomer = msg.senderRole === "customer";
                  return (
                    <div
                      key={msg.id}
                      className={cn(
                        "flex flex-col gap-1.5",
                        isCustomer ? "items-end" : "items-start"
                      )}
                    >
                      <div
                        className={cn(
                          "flex items-center gap-2 text-xs text-zinc-500",
                          isCustomer ? "flex-row-reverse" : "flex-row"
                        )}
                      >
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 font-semibold",
                            isCustomer ? "text-indigo-700" : "text-zinc-800"
                          )}
                        >
                          {isCustomer ? (
                            <User className="size-3.5" />
                          ) : (
                            <Headset className="size-3.5 text-emerald-600" />
                          )}
                          <span>
                            {isCustomer
                              ? "You (Customer)"
                              : `${msg.senderName} · ShopMate Support Agent`}
                          </span>
                        </span>
                        <span>·</span>
                        <span>{formatDate(msg.createdAt)}</span>
                      </div>

                      <div
                        className={cn(
                          "max-w-[90%] rounded-xl border px-4 py-3 text-sm leading-relaxed sm:max-w-[82%]",
                          isCustomer
                            ? "border-indigo-200 bg-indigo-50 text-zinc-900"
                            : "border-zinc-200 bg-zinc-50 text-zinc-800"
                        )}
                      >
                        {msg.body}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <Separator />

            {/* Reply Composer or Closed Notice */}
            {isClosed ? (
              <div className="flex items-center gap-2.5 bg-zinc-50 px-6 py-4 text-sm text-zinc-600">
                <Lock className="size-4 text-zinc-400" />
                <span>
                  This ticket is closed. Need more help? Open a{" "}
                  <Link
                    href="/account/tickets"
                    className="font-medium text-indigo-600 hover:underline"
                  >
                    new support ticket
                  </Link>
                  .
                </span>
              </div>
            ) : (
              <form onSubmit={handleSendReply} className="space-y-3 p-6">
                <label
                  htmlFor="ticket-reply"
                  className="block text-xs font-semibold text-zinc-700"
                >
                  Write a Reply
                </label>
                <textarea
                  id="ticket-reply"
                  rows={3}
                  value={replyBody}
                  onChange={(e) => setReplyBody(e.target.value)}
                  placeholder="Share additional details or respond to ShopMate Support..."
                  className="w-full rounded-md border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/20 focus:outline-none"
                />
                <div className="flex justify-end">
                  <Button
                    type="submit"
                    disabled={!replyBody.trim()}
                    className="bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    <Send className="size-4" />
                    <span>Send Reply</span>
                  </Button>
                </div>
              </form>
            )}
          </div>
        </div>

        {/* Metadata Sidebar (4 cols) */}
        <aside className="space-y-6 lg:col-span-4">
          <div className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
            <h2 className="text-base font-semibold text-zinc-900">
              Ticket Details
            </h2>

            <dl className="mt-4 space-y-3.5 text-sm">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-zinc-500">Ticket ID</dt>
                <dd className="font-mono font-semibold text-zinc-900">
                  {ticket.ticketNumber}
                </dd>
              </div>

              <div className="flex items-center justify-between gap-3">
                <dt className="text-zinc-500">Status</dt>
                <dd>
                  <StatusBadge status={ticket.status} />
                </dd>
              </div>

              <div className="flex items-center justify-between gap-3">
                <dt className="text-zinc-500">Topic</dt>
                <dd className="font-medium text-zinc-900">
                  {formatStatusLabel(ticket.category)}
                </dd>
              </div>

              <div className="flex items-center justify-between gap-3">
                <dt className="text-zinc-500">Created</dt>
                <dd className="text-zinc-700">
                  {formatDate(ticket.createdAt)}
                </dd>
              </div>

              <div className="flex items-center justify-between gap-3">
                <dt className="text-zinc-500">Last Updated</dt>
                <dd className="text-zinc-700">
                  {formatDate(ticket.updatedAt)}
                </dd>
              </div>

              {ticket.orderNumber ? (
                <div className="flex items-center justify-between gap-3 border-t border-zinc-100 pt-3">
                  <dt className="text-zinc-500">Linked Order</dt>
                  <dd>
                    <Link
                      href={`/account/orders/${ticket.orderNumber}`}
                      className="font-mono font-semibold text-indigo-600 hover:underline"
                    >
                      {ticket.orderNumber}
                    </Link>
                  </dd>
                </div>
              ) : null}

              {ticket.rmaNumber ? (
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-zinc-500">Linked Return</dt>
                  <dd>
                    <Link
                      href={`/account/returns/${ticket.rmaNumber}`}
                      className="font-mono font-semibold text-indigo-600 hover:underline"
                    >
                      {ticket.rmaNumber}
                    </Link>
                  </dd>
                </div>
              ) : null}
            </dl>

            {canResolve ? (
              <div className="mt-6 border-t border-zinc-100 pt-4">
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleMarkResolved}
                  className="w-full border-zinc-200 text-zinc-700 hover:bg-zinc-50"
                >
                  <CheckCircle2 className="size-4 text-emerald-600" />
                  <span>Mark as Resolved</span>
                </Button>
              </div>
            ) : null}
          </div>
        </aside>
      </div>
    </div>
  );
}
