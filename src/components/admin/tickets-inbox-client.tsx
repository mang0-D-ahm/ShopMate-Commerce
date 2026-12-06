"use client";

import { cn } from "cn";
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  Clock,
  Eye,
  LifeBuoy,
  MessageSquare,
  Search,
  X,
} from "lucide-react";
import Link from "next/link";
import * as React from "react";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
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

export function AdminTicketsSkeleton() {
  return (
    <div className="space-y-5">
      <Skeleton className="h-24 w-full rounded-xl" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
      </div>
      <Skeleton className="h-80 w-full rounded-xl" />
    </div>
  );
}

export function AdminTicketsInboxClient() {
  const { currentUser } = useAuth();
  const { tickets } = useTickets();

  const [searchQuery, setSearchQuery] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("all");
  const [aiHandoffOnly, setAiHandoffOnly] = React.useState(false);

  const activeRole = currentUser?.staffRole;
  const canView = canViewCustomersOrTickets(activeRole);
  const canWrite = canWriteCustomersOrTickets(activeRole);
  const maskPii = shouldMaskCustomerPii(activeRole);

  const staffById = React.useMemo(
    () =>
      new Map(
        USERS.filter((u) => u.userType === "staff").map((u) => [
          u.id,
          u.fullName,
        ])
      ),
    []
  );

  const kpis = React.useMemo(() => {
    let open = 0;
    let pendingCustomer = 0;
    let escalated = 0;
    let aiHandoffs = 0;

    for (const t of tickets) {
      if (t.status === "open") open += 1;
      else if (t.status === "pending_customer") pendingCustomer += 1;
      else if (t.status === "escalated") escalated += 1;
      if (t.aiHandoff) aiHandoffs += 1;
    }

    return { open, pendingCustomer, escalated, aiHandoffs };
  }, [tickets]);

  const filteredTickets = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tickets.filter((ticket) => {
      if (statusFilter !== "all" && ticket.status !== statusFilter) {
        return false;
      }
      if (aiHandoffOnly && !ticket.aiHandoff) {
        return false;
      }
      if (q) {
        const haystack = `${ticket.ticketNumber} ${ticket.subject} ${ticket.customerName} ${maskPii ? "" : ticket.customerEmail} ${ticket.orderNumber ?? ""} ${ticket.rmaNumber ?? ""}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [tickets, statusFilter, aiHandoffOnly, searchQuery, maskPii]);

  if (!canView) {
    return <RestrictedAccessCard role={activeRole} areaName="Support Inbox" />;
  }

  return (
    <div className="space-y-6">
      {!canWrite ? (
        <div className="flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <Eye className="size-4 shrink-0 text-amber-700" />
          <span>
            <strong>Read-Only Analyst View:</strong> Customer PII is masked and
            agent replies, assignments, and status transitions are disabled.
          </span>
        </div>
      ) : null}

      <div className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
          Support Inbox
        </h1>
        <p className="mt-1 text-sm text-zinc-600">
          Triage customer inquiries, AI concierge handoffs, and order/RMA
          escalations across all 6 ticket states.
        </p>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-600">Open</span>
            <LifeBuoy className="size-4 text-sky-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-zinc-900">
            {kpis.open}
          </p>
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-600">
              Pending Customer
            </span>
            <Clock className="size-4 text-amber-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-zinc-900">
            {kpis.pendingCustomer}
          </p>
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-600">
              Escalated
            </span>
            <AlertTriangle className="size-4 text-rose-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-rose-700">
            {kpis.escalated}
          </p>
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-600">
              AI Handoffs
            </span>
            <Bot className="size-4 text-indigo-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-indigo-700">
            {kpis.aiHandoffs}
          </p>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-zinc-200 bg-white p-4 shadow-sm md:grid-cols-12">
        <div className="relative md:col-span-5">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search SUP-XXXX, subject, customer, order/RMA..."
            className="h-9 pl-9 pr-8 text-sm"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label="Clear ticket search"
              className="absolute top-1/2 right-2.5 -translate-y-1/2 text-zinc-400 hover:text-zinc-700"
            >
              <X className="size-3.5" />
            </button>
          ) : null}
        </div>

        <div className="md:col-span-4">
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="h-9 w-full bg-white text-xs">
              <SelectValue placeholder="All 6 Ticket Statuses" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Ticket Statuses</SelectItem>
              {ALL_TICKET_STATUSES.map((st) => (
                <SelectItem key={st} value={st}>
                  {formatStatusLabel(st)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex items-center md:col-span-3">
          <button
            type="button"
            onClick={() => setAiHandoffOnly((v) => !v)}
            className={cn(
              "flex h-9 w-full items-center justify-center gap-2 rounded-lg border px-3 text-xs font-medium transition-colors",
              aiHandoffOnly
                ? "border-indigo-600 bg-indigo-50 text-indigo-700"
                : "border-zinc-200 bg-zinc-50 text-zinc-600 hover:border-zinc-300"
            )}
          >
            <Bot className="size-3.5" />
            <span>AI Handoffs Only</span>
          </button>
        </div>
      </div>

      {filteredTickets.length === 0 ? (
        <div className="rounded-xl border border-zinc-200 bg-white px-6 py-16 text-center shadow-sm">
          <MessageSquare className="mx-auto size-10 text-zinc-300" />
          <h2 className="mt-3 text-base font-semibold text-zinc-900">
            No support tickets match your filters
          </h2>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setSearchQuery("");
              setStatusFilter("all");
              setAiHandoffOnly(false);
            }}
            className="mt-4 border-zinc-200 text-xs"
          >
            Reset Filters
          </Button>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="border-zinc-200 bg-zinc-50/70 hover:bg-zinc-50/70">
                  <TableHead className="px-5 text-xs font-semibold text-zinc-600">
                    Ticket ID
                  </TableHead>
                  <TableHead className="text-xs font-semibold text-zinc-600">
                    Subject &amp; Context
                  </TableHead>
                  <TableHead className="text-xs font-semibold text-zinc-600">
                    Customer
                  </TableHead>
                  <TableHead className="text-xs font-semibold text-zinc-600">
                    Assigned Agent
                  </TableHead>
                  <TableHead className="text-xs font-semibold text-zinc-600">
                    Status
                  </TableHead>
                  <TableHead className="text-xs font-semibold text-zinc-600">
                    Last Updated
                  </TableHead>
                  <TableHead className="px-5 text-right text-xs font-semibold text-zinc-600">
                    Action
                  </TableHead>
                </TableRow>
              </TableHeader>

              <TableBody>
                {filteredTickets.map((ticket) => {
                  const agentName =
                    ticket.assignedStaffName ??
                    (ticket.assignedStaffId
                      ? staffById.get(ticket.assignedStaffId) ??
                        ticket.assignedStaffId
                      : "Unassigned");

                  return (
                    <TableRow
                      key={ticket.id}
                      className="border-zinc-200 text-[13px]"
                    >
                      <TableCell className="px-5 font-mono font-semibold text-zinc-900">
                        <Link
                          href={`/admin/tickets/${ticket.id}`}
                          className="hover:text-indigo-600"
                        >
                          {ticket.ticketNumber}
                        </Link>
                      </TableCell>

                      <TableCell className="max-w-sm">
                        <Link
                          href={`/admin/tickets/${ticket.id}`}
                          className="block truncate font-medium text-zinc-900 hover:text-indigo-600"
                        >
                          {ticket.subject}
                        </Link>
                        <div className="mt-1 flex flex-wrap gap-1.5">
                          {ticket.orderNumber ? (
                            <Badge
                              variant="outline"
                              className="border-zinc-200 bg-zinc-50 font-mono text-[10px] text-zinc-700"
                            >
                              {ticket.orderNumber}
                            </Badge>
                          ) : null}
                          {ticket.rmaNumber ? (
                            <Badge
                              variant="outline"
                              className="border-zinc-200 bg-zinc-50 font-mono text-[10px] text-zinc-700"
                            >
                              {ticket.rmaNumber}
                            </Badge>
                          ) : null}
                          {ticket.aiHandoff ? (
                            <Badge
                              variant="outline"
                              className="border-indigo-200 bg-indigo-50 text-[10px] text-indigo-700"
                            >
                              <Bot className="size-3" />
                              <span>AI Handoff</span>
                            </Badge>
                          ) : null}
                        </div>
                      </TableCell>

                      <TableCell>
                        <p className="font-medium text-zinc-900">
                          {ticket.customerName}
                        </p>
                        <p className="text-xs text-zinc-500">
                          {maskPii
                            ? maskEmail(ticket.customerEmail)
                            : ticket.customerEmail}
                        </p>
                      </TableCell>

                      <TableCell className="text-xs text-zinc-700">
                        {agentName}
                      </TableCell>

                      <TableCell>
                        <StatusBadge status={ticket.status} />
                      </TableCell>

                      <TableCell className="whitespace-nowrap text-xs text-zinc-600">
                        {formatDate(ticket.updatedAt)}
                      </TableCell>

                      <TableCell className="px-5 text-right">
                        <Link
                          href={`/admin/tickets/${ticket.id}`}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-700"
                        >
                          <span>Open</span>
                          <ArrowRight className="size-3" />
                        </Link>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </div>
      )}
    </div>
  );
}
