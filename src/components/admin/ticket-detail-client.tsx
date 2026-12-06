"use client";

import { cn } from "cn";
import {
  AlertTriangle,
  ArrowLeft,
  Bot,
  CheckCircle2,
  Eye,
  Headset,
  Lock,
  Send,
  User,
} from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { toast } from "sonner";
import { RestrictedAccessCard } from "@/components/admin/restricted-access-card";
import { StatusBadge } from "@/components/shared/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/context/auth-context";
import { useTickets } from "@/context/tickets-context";
import { USERS } from "@/data/mock-db";
import {
  canViewCustomersOrTickets,
  canWriteCustomersOrTickets,
  maskEmail,
  shouldMaskCustomerPii,
} from "@/lib/commerce-rules";
import { formatDate, formatStatusLabel } from "@/lib/format";
import type { TicketStatus } from "@/types/commerce";

const ALL_TICKET_STATUSES: TicketStatus[] = [
  "open",
  "pending_customer",
  "pending_internal",
  "escalated",
  "resolved",
  "closed",
];

const ASSIGNABLE_STAFF = USERS.filter(
  (u) =>
    u.userType === "staff" &&
    (u.staffRole === "support" ||
      u.staffRole === "store_manager" ||
      u.staffRole === "super_admin")
);

export function AdminTicketDetailSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-24 w-full rounded-xl" />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-8">
          <Skeleton className="h-28 rounded-xl" />
          <Skeleton className="h-80 rounded-xl" />
        </div>
        <div className="lg:col-span-4">
          <Skeleton className="h-72 rounded-xl" />
        </div>
      </div>
    </div>
  );
}

export function AdminTicketDetailClient({ ticketId }: { ticketId: string }) {
  const { currentUser } = useAuth();
  const {
    getTicketById,
    assignTicket,
    updateTicketStatus,
    addStaffReply,
  } = useTickets();

  const [replyMode, setReplyMode] = React.useState<"public" | "internal">(
    "public"
  );
  const [replyBody, setReplyBody] = React.useState("");

  const activeRole = currentUser?.staffRole;
  const canView = canViewCustomersOrTickets(activeRole);
  const canWrite = canWriteCustomersOrTickets(activeRole);
  const maskPii = shouldMaskCustomerPii(activeRole);

  const ticket = getTicketById(ticketId);

  if (!canView) {
    return <RestrictedAccessCard role={activeRole} areaName="Support Inbox" />;
  }

  if (!ticket) {
    return (
      <div className="rounded-xl border border-zinc-200 bg-white p-12 text-center shadow-sm">
        <h1 className="text-xl font-semibold text-zinc-900">
          Ticket not found
        </h1>
        <Button
          asChild
          variant="outline"
          className="mt-6 border-zinc-200 text-zinc-700"
        >
          <Link href="/admin/tickets">
            <ArrowLeft className="size-4" />
            <span>Back to Support Inbox</span>
          </Link>
        </Button>
      </div>
    );
  }

  const aiTranscriptMessages = ticket.messages.filter(
    (m) => m.senderRole === "ai_assistant"
  );
  const threadMessages = ticket.messages.filter(
    (m) => m.senderRole !== "ai_assistant"
  );

  const currentAssignedValue = ticket.assignedStaffId
    ? ticket.assignedStaffId
    : ticket.assignedStaffName
      ? ticket.assignedStaffName
      : "unassigned";

  const handleStatusChange = async (nextStatus: string) => {
    const typed = nextStatus as TicketStatus;
    const res = await updateTicketStatus(ticket.id, typed);
    if (res.ok) {
      toast.success(
        `Ticket ${ticket.ticketNumber} status updated to ${formatStatusLabel(typed)}`
      );
    } else {
      toast.error(res.error);
    }
  };

  const handleAssignChange = async (val: string) => {
    const res = await assignTicket(ticket.id, val === "unassigned" ? null : val);
    if (res.ok) {
      toast.success(
        val === "unassigned"
          ? "Ticket unassigned"
          : `Assigned to ${res.ticket.assignedStaffName ?? "Agent"}`
      );
    } else {
      toast.error(res.error);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const isInternalNote = replyMode === "internal";
    const res = await addStaffReply(ticket.id, {
      authorName: currentUser?.fullName ?? "ShopMate Support",
      body: replyBody,
      isInternalNote,
    });
    if (res.ok) {
      setReplyBody("");
      toast.success(
        isInternalNote
          ? "Internal staff note saved"
          : "Public reply sent to customer"
      );
    } else {
      toast.error(res.error);
    }
  };

  return (
    <div className="space-y-6">
      {!canWrite ? (
        <div className="flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <Eye className="size-4 shrink-0 text-amber-700" />
          <span>
            <strong>Read-Only Analyst View:</strong> Customer email PII is
            masked and agent replies/mutations are disabled.
          </span>
        </div>
      ) : null}

      {/* Header */}
      <div className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
        <div className="flex items-center gap-2 text-xs text-zinc-500">
          <Link href="/admin" className="hover:text-zinc-900">
            Admin
          </Link>
          <span>/</span>
          <Link href="/admin/tickets" className="hover:text-zinc-900">
            Support Inbox
          </Link>
          <span>/</span>
          <span className="font-mono font-medium text-zinc-800">
            {ticket.ticketNumber}
          </span>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1.5">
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
            <h1 className="text-xl font-semibold tracking-tight text-zinc-900">
              {ticket.subject}
            </h1>
          </div>
        </div>
      </div>

      {/* 2-Column Layout */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Thread Column (8 cols) */}
        <div className="space-y-6 lg:col-span-8">
          {/* AI Handoff Context Banner */}
          {ticket.aiHandoff ? (
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-5 shadow-xs">
              <div className="flex items-start gap-3">
                <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-indigo-200 bg-white text-indigo-600">
                  <Bot className="size-4" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-indigo-950">
                    AI Handoff Context Summary
                  </p>
                  {aiTranscriptMessages.length > 0 ? (
                    aiTranscriptMessages.map((msg) => (
                      <p
                        key={msg.id}
                        className="text-sm leading-relaxed text-indigo-900/90"
                      >
                        {msg.body}
                      </p>
                    ))
                  ) : (
                    <p className="text-sm text-indigo-900/90">
                      Escalated from ShopMate AI Concierge for specialist human
                      handling.
                    </p>
                  )}
                </div>
              </div>
            </div>
          ) : null}

          {/* Conversation Thread & Composer */}
          <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm">
            <div className="border-b border-zinc-200 px-6 py-4">
              <h2 className="text-base font-semibold text-zinc-900">
                Conversation &amp; Internal Notes ({threadMessages.length})
              </h2>
            </div>

            <div className="space-y-4 p-6">
              {threadMessages.map((msg) => {
                const isCustomer = msg.senderRole === "customer";
                const isInternal = Boolean(msg.isInternal);

                return (
                  <div
                    key={msg.id}
                    className={cn(
                      "flex flex-col gap-1.5",
                      isCustomer ? "items-start" : "items-end"
                    )}
                  >
                    <div className="flex items-center gap-2 text-xs text-zinc-500">
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 font-semibold",
                          isInternal
                            ? "text-amber-800"
                            : isCustomer
                              ? "text-zinc-900"
                              : "text-indigo-700"
                        )}
                      >
                        {isInternal ? (
                          <Lock className="size-3.5" />
                        ) : isCustomer ? (
                          <User className="size-3.5" />
                        ) : (
                          <Headset className="size-3.5" />
                        )}
                        <span>
                          {isInternal
                            ? `${msg.senderName} · Internal Staff Note`
                            : isCustomer
                              ? `${msg.senderName} (Customer)`
                              : `${msg.senderName} · Support Agent (Public)`}
                        </span>
                      </span>
                      <span>·</span>
                      <span>{formatDate(msg.createdAt)}</span>
                    </div>

                    <div
                      className={cn(
                        "max-w-[90%] rounded-xl border px-4 py-3 text-sm leading-relaxed sm:max-w-[85%]",
                        isInternal
                          ? "border-amber-200 bg-amber-50/70 text-amber-950"
                          : isCustomer
                            ? "border-zinc-200 bg-zinc-50 text-zinc-800"
                            : "border-indigo-200 bg-indigo-50 text-zinc-900"
                      )}
                    >
                      {msg.body}
                    </div>
                  </div>
                );
              })}
            </div>

            <Separator />

            {canWrite ? (
              <form onSubmit={handleSend} className="space-y-3 p-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex rounded-lg border border-zinc-200 bg-zinc-50 p-0.5">
                    <button
                      type="button"
                      onClick={() => setReplyMode("public")}
                      className={cn(
                        "rounded-md px-3 py-1 text-xs font-medium transition-colors",
                        replyMode === "public"
                          ? "bg-white text-indigo-700 shadow-xs"
                          : "text-zinc-600"
                      )}
                    >
                      Public Reply
                    </button>
                    <button
                      type="button"
                      onClick={() => setReplyMode("internal")}
                      className={cn(
                        "rounded-md px-3 py-1 text-xs font-medium transition-colors",
                        replyMode === "internal"
                          ? "bg-amber-100 text-amber-900 shadow-xs"
                          : "text-zinc-600"
                      )}
                    >
                      Internal Note
                    </button>
                  </div>

                  <span className="text-[11px] text-zinc-500">
                    {replyMode === "public"
                      ? "Visible to customer · moves Open → Pending Customer"
                      : "Staff-only amber callout · hidden from customer"}
                  </span>
                </div>

                <textarea
                  rows={3}
                  value={replyBody}
                  onChange={(e) => setReplyBody(e.target.value)}
                  placeholder={
                    replyMode === "public"
                      ? "Write a helpful reply to the customer..."
                      : "Record internal investigation notes or escalation context..."
                  }
                  className={cn(
                    "w-full rounded-md border px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:ring-2 focus:outline-none",
                    replyMode === "internal"
                      ? "border-amber-200 bg-amber-50/30 focus:border-amber-500 focus:ring-amber-500/20"
                      : "border-zinc-200 bg-white focus:border-indigo-600 focus:ring-indigo-600/20"
                  )}
                />

                <div className="flex justify-end">
                  <Button
                    type="submit"
                    disabled={!replyBody.trim()}
                    className="bg-indigo-600 text-xs text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    <Send className="size-3.5" />
                    <span>
                      {replyMode === "internal"
                        ? "Save Internal Note"
                        : "Send Public Reply"}
                    </span>
                  </Button>
                </div>
              </form>
            ) : null}
          </div>
        </div>

        {/* Right Ticket Controls Sidebar (4 cols) */}
        <aside className="space-y-6 lg:col-span-4">
          <section className="space-y-4 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
            <h2 className="text-base font-semibold text-zinc-900">
              Ticket Controls
            </h2>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700">
                Status
              </label>
              <Select
                disabled={!canWrite}
                value={ticket.status}
                onValueChange={handleStatusChange}
              >
                <SelectTrigger className="h-9 w-full bg-white text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ALL_TICKET_STATUSES.map((st) => (
                    <SelectItem key={st} value={st}>
                      {formatStatusLabel(st)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700">
                Assigned Agent
              </label>
              <Select
                disabled={!canWrite}
                value={currentAssignedValue}
                onValueChange={handleAssignChange}
              >
                <SelectTrigger className="h-9 w-full bg-white text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="unassigned">Unassigned</SelectItem>
                  {ASSIGNABLE_STAFF.map((staff) => (
                    <SelectItem key={staff.id} value={staff.id}>
                      {staff.fullName} ({formatStatusLabel(staff.staffRole ?? "staff")})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {canWrite ? (
              <div className="flex flex-wrap gap-2 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={ticket.status === "escalated"}
                  onClick={() => handleStatusChange("escalated")}
                  className="flex-1 border-rose-200 text-xs text-rose-700 hover:bg-rose-50"
                >
                  <AlertTriangle className="size-3.5" />
                  <span>Escalate</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={ticket.status === "resolved"}
                  onClick={() => handleStatusChange("resolved")}
                  className="flex-1 border-emerald-200 text-xs text-emerald-700 hover:bg-emerald-50"
                >
                  <CheckCircle2 className="size-3.5" />
                  <span>Resolve</span>
                </Button>
              </div>
            ) : null}
          </section>

          <section className="space-y-3 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
            <h2 className="text-base font-semibold text-zinc-900">
              Linked Context
            </h2>
            <dl className="space-y-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-zinc-500">Customer 360</dt>
                <dd>
                  <Link
                    href={`/admin/customers/${ticket.customerId}`}
                    className="font-semibold text-indigo-600 hover:underline"
                  >
                    {ticket.customerName}
                  </Link>
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-zinc-500">Customer Email</dt>
                <dd className="text-zinc-700">
                  {maskPii
                    ? maskEmail(ticket.customerEmail)
                    : ticket.customerEmail}
                </dd>
              </div>
              {ticket.orderNumber ? (
                <div className="flex items-center justify-between gap-2 border-t border-zinc-100 pt-2">
                  <dt className="text-zinc-500">Linked Order</dt>
                  <dd>
                    <Link
                      href={`/admin/orders/${ticket.orderNumber}`}
                      className="font-mono font-semibold text-indigo-600 hover:underline"
                    >
                      {ticket.orderNumber}
                    </Link>
                  </dd>
                </div>
              ) : null}
              {ticket.rmaNumber ? (
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-zinc-500">Linked Return</dt>
                  <dd>
                    <Link
                      href={`/admin/returns/${ticket.rmaNumber}`}
                      className="font-mono font-semibold text-indigo-600 hover:underline"
                    >
                      {ticket.rmaNumber}
                    </Link>
                  </dd>
                </div>
              ) : null}
            </dl>
          </section>
        </aside>
      </div>
    </div>
  );
}
