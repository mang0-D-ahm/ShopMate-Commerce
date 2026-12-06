"use client";

import { cn } from "cn";
import {
  ArrowRight,
  Bot,
  LifeBuoy,
  MessageSquare,
  Plus,
  Search,
  X,
} from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { toast } from "sonner";
import { StatusBadge } from "@/components/shared/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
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
import { useOrders } from "@/context/orders-context";
import { useReturns } from "@/context/returns-context";
import { useTickets } from "@/context/tickets-context";
import { formatDate } from "@/lib/format";
import type { SupportTicket } from "@/types/commerce";

type TicketFilterTab = "all" | "open" | "waiting" | "resolved_closed";

const FILTER_TABS: { key: TicketFilterTab; label: string }[] = [
  { key: "all", label: "All" },
  { key: "open", label: "Open" },
  { key: "waiting", label: "Waiting on You" },
  { key: "resolved_closed", label: "Resolved / Closed" },
];

const TICKET_CATEGORIES: {
  value: SupportTicket["category"];
  label: string;
}[] = [
  { value: "order", label: "Order Question" },
  { value: "shipping", label: "Shipping & Delivery" },
  { value: "return", label: "Returns & Exchanges" },
  { value: "product", label: "Product Support" },
  { value: "billing", label: "Billing & Invoices" },
  { value: "account", label: "Account & Security" },
];

export function TicketsSkeleton() {
  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
        <Skeleton className="h-8 w-52" />
        <Skeleton className="mt-2 h-4 w-80" />
        <div className="mt-5 flex justify-between gap-4">
          <Skeleton className="h-9 w-72 rounded-full" />
          <Skeleton className="h-9 w-64 rounded-lg" />
        </div>
      </div>
      <Skeleton className="h-72 w-full rounded-xl" />
    </div>
  );
}

export function TicketsListClient() {
  const { currentUser } = useAuth();
  const { getCustomerOrders } = useOrders();
  const { getCustomerReturns } = useReturns();
  const { getCustomerTickets, createTicket } = useTickets();

  const [searchQuery, setSearchQuery] = React.useState("");
  const [activeTab, setActiveTab] = React.useState<TicketFilterTab>("all");
  const [dialogOpen, setDialogOpen] = React.useState(false);

  const [subject, setSubject] = React.useState("");
  const [category, setCategory] =
    React.useState<SupportTicket["category"]>("order");
  const [linkedRef, setLinkedRef] = React.useState<string>("none");
  const [message, setMessage] = React.useState("");
  const [formError, setFormError] = React.useState("");

  const customerOrders = React.useMemo(
    () => (currentUser ? getCustomerOrders(currentUser.email) : []),
    [currentUser, getCustomerOrders]
  );

  const customerReturns = React.useMemo(
    () =>
      currentUser
        ? getCustomerReturns(currentUser.id, currentUser.email)
        : [],
    [currentUser, getCustomerReturns]
  );

  const customerTickets = React.useMemo(
    () =>
      currentUser
        ? getCustomerTickets(currentUser.id, currentUser.email)
        : [],
    [currentUser, getCustomerTickets]
  );

  const filteredTickets = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return customerTickets.filter((ticket) => {
      if (activeTab === "open") {
        if (
          ticket.status !== "open" &&
          ticket.status !== "pending_internal" &&
          ticket.status !== "escalated"
        ) {
          return false;
        }
      } else if (activeTab === "waiting") {
        if (ticket.status !== "pending_customer") {
          return false;
        }
      } else if (activeTab === "resolved_closed") {
        if (ticket.status !== "resolved" && ticket.status !== "closed") {
          return false;
        }
      }

      if (q) {
        const haystack = `${ticket.ticketNumber} ${ticket.subject} ${ticket.orderNumber ?? ""} ${ticket.rmaNumber ?? ""}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });
  }, [customerTickets, activeTab, searchQuery]);

  if (!currentUser) return null;

  const openNewTicketDialog = () => {
    setSubject("");
    setCategory("order");
    setLinkedRef("none");
    setMessage("");
    setFormError("");
    setDialogOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim()) {
      setFormError("Please enter a concise subject for your ticket.");
      return;
    }
    if (!message.trim()) {
      setFormError("Please tell our support team how we can help.");
      return;
    }

    let orderNumber: string | undefined;
    let rmaNumber: string | undefined;

    if (linkedRef.startsWith("order:")) {
      orderNumber = linkedRef.replace("order:", "");
    } else if (linkedRef.startsWith("rma:")) {
      rmaNumber = linkedRef.replace("rma:", "");
      const matchedRma = customerReturns.find((r) => r.rmaNumber === rmaNumber);
      if (matchedRma) {
        orderNumber = matchedRma.orderNumber;
      }
    }

    const result = await createTicket({
      subject,
      category,
      message,
      orderNumber,
      rmaNumber,
    });

    if (result.ok) {
      toast.success(`Support ticket ${result.ticket.ticketNumber} opened`, {
        description: "Our support team typically replies within a few hours.",
      });
      setDialogOpen(false);
    } else {
      setFormError(result.error);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Filters */}
      <div className="space-y-5 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
              Support Tickets
            </h1>
            <p className="text-sm text-zinc-600">
              Message ShopMate Support about an order, shipment, return, or
              account question.
            </p>
          </div>

          <Button
            type="button"
            onClick={openNewTicketDialog}
            className="bg-indigo-600 text-white hover:bg-indigo-700"
          >
            <Plus className="size-4" />
            <span>New Support Ticket</span>
          </Button>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap gap-1.5">
            {FILTER_TABS.map((tab) => {
              const active = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveTab(tab.key)}
                  className={cn(
                    "rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors",
                    active
                      ? "border-indigo-600 bg-indigo-50 text-indigo-700"
                      : "border-zinc-200 bg-zinc-50 text-zinc-600 hover:border-zinc-300 hover:text-zinc-900"
                  )}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search ticket ID, subject, order..."
              className="pl-9 pr-8 text-sm"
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
        </div>
      </div>

      {/* Tickets Table / Empty State */}
      {filteredTickets.length === 0 ? (
        <div className="rounded-xl border border-zinc-200 bg-white px-6 py-16 text-center shadow-sm">
          <div className="mx-auto flex size-12 items-center justify-center rounded-full border border-zinc-200 bg-zinc-50 text-zinc-500">
            <LifeBuoy className="size-5" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-zinc-900">
            {customerTickets.length === 0
              ? "No support tickets yet"
              : "No tickets match your filter"}
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-zinc-500">
            {customerTickets.length === 0
              ? "Need help with a delivery, invoice, or RMA? Start a conversation with ShopMate Support."
              : "Try clearing your search or selecting another status tab."}
          </p>
          <Button
            type="button"
            onClick={openNewTicketDialog}
            className="mt-6 bg-indigo-600 text-white hover:bg-indigo-700"
          >
            <Plus className="size-4" />
            <span>New Support Ticket</span>
          </Button>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="border-zinc-200 bg-zinc-50/70 hover:bg-zinc-50/70">
                  <TableHead className="px-6 text-xs font-semibold text-zinc-600">
                    Ticket
                  </TableHead>
                  <TableHead className="text-xs font-semibold text-zinc-600">
                    Subject &amp; Context
                  </TableHead>
                  <TableHead className="text-xs font-semibold text-zinc-600">
                    Messages
                  </TableHead>
                  <TableHead className="text-xs font-semibold text-zinc-600">
                    Last Updated
                  </TableHead>
                  <TableHead className="text-xs font-semibold text-zinc-600">
                    Status
                  </TableHead>
                  <TableHead className="px-6 text-right text-xs font-semibold text-zinc-600">
                    Thread
                  </TableHead>
                </TableRow>
              </TableHeader>

              <TableBody>
                {filteredTickets.map((ticket) => {
                  const visibleMessageCount = ticket.messages.filter(
                    (m) => !m.isInternal
                  ).length;

                  return (
                    <TableRow key={ticket.id} className="border-zinc-200">
                      <TableCell className="px-6 align-top">
                        <Link
                          href={`/account/tickets/${ticket.id}`}
                          className="font-mono text-sm font-semibold text-zinc-900 hover:text-indigo-600"
                        >
                          {ticket.ticketNumber}
                        </Link>
                      </TableCell>

                      <TableCell className="max-w-md align-top">
                        <div className="space-y-1.5">
                          <Link
                            href={`/account/tickets/${ticket.id}`}
                            className="block font-medium text-zinc-900 transition-colors hover:text-indigo-600"
                          >
                            {ticket.subject}
                          </Link>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {ticket.orderNumber ? (
                              <Badge
                                variant="outline"
                                className="border-zinc-200 bg-zinc-50 font-mono text-[11px] font-medium text-zinc-700"
                              >
                                {ticket.orderNumber}
                              </Badge>
                            ) : null}
                            {ticket.rmaNumber ? (
                              <Badge
                                variant="outline"
                                className="border-zinc-200 bg-zinc-50 font-mono text-[11px] font-medium text-zinc-700"
                              >
                                {ticket.rmaNumber}
                              </Badge>
                            ) : null}
                            {ticket.aiHandoff ? (
                              <Badge
                                variant="outline"
                                className="border-indigo-200 bg-indigo-50 text-[11px] font-medium text-indigo-700"
                              >
                                <Bot className="size-3" />
                                <span>AI Handoff</span>
                              </Badge>
                            ) : null}
                          </div>
                        </div>
                      </TableCell>

                      <TableCell className="align-top">
                        <span className="inline-flex items-center gap-1.5 font-mono text-xs text-zinc-600">
                          <MessageSquare className="size-3.5 text-zinc-400" />
                          <span>{visibleMessageCount}</span>
                        </span>
                      </TableCell>

                      <TableCell className="align-top text-xs text-zinc-600">
                        {formatDate(ticket.updatedAt)}
                      </TableCell>

                      <TableCell className="align-top">
                        <StatusBadge status={ticket.status} />
                      </TableCell>

                      <TableCell className="px-6 text-right align-top">
                        <Link
                          href={`/account/tickets/${ticket.id}`}
                          className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-700"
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

      {/* New Support Ticket Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="p-6 sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold text-zinc-900">
              New Support Ticket
            </DialogTitle>
            <DialogDescription className="text-xs text-zinc-500">
              Include an order or return reference if applicable so our support
              specialist has full context right away.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700">
                Subject <span className="text-rose-600">*</span>
              </label>
              <Input
                value={subject}
                onChange={(e) => {
                  setSubject(e.target.value);
                  setFormError("");
                }}
                placeholder="e.g., Missing tracking scan on recent shipment"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-700">
                  Topic / Category <span className="text-rose-600">*</span>
                </label>
                <Select
                  value={category}
                  onValueChange={(value) =>
                    setCategory(value as SupportTicket["category"])
                  }
                >
                  <SelectTrigger className="w-full bg-white">
                    <SelectValue placeholder="Choose topic" />
                  </SelectTrigger>
                  <SelectContent>
                    {TICKET_CATEGORIES.map((cat) => (
                      <SelectItem key={cat.value} value={cat.value}>
                        {cat.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-700">
                  Linked Order or Return (Optional)
                </label>
                <Select value={linkedRef} onValueChange={setLinkedRef}>
                  <SelectTrigger className="w-full bg-white">
                    <SelectValue placeholder="None" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">No linked order/RMA</SelectItem>
                    {customerOrders.length > 0 ? (
                      <SelectGroup>
                        <SelectLabel>Your Orders</SelectLabel>
                        {customerOrders.map((ord) => (
                          <SelectItem
                            key={ord.id}
                            value={`order:${ord.orderNumber}`}
                          >
                            {ord.orderNumber} ({formatDate(ord.createdAt)})
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    ) : null}
                    {customerReturns.length > 0 ? (
                      <SelectGroup>
                        <SelectLabel>Your Returns</SelectLabel>
                        {customerReturns.map((rma) => (
                          <SelectItem
                            key={rma.id}
                            value={`rma:${rma.rmaNumber}`}
                          >
                            {rma.rmaNumber} · {rma.orderNumber}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    ) : null}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700">
                Message <span className="text-rose-600">*</span>
              </label>
              <textarea
                rows={4}
                value={message}
                onChange={(e) => {
                  setMessage(e.target.value);
                  setFormError("");
                }}
                placeholder="Describe what happened and how we can resolve it..."
                className="w-full rounded-md border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/20 focus:outline-none"
              />
            </div>

            {formError ? (
              <p className="text-xs font-medium text-rose-600">{formError}</p>
            ) : null}

            <DialogFooter className="mt-2 bg-zinc-50 px-6 py-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
                className="border-zinc-200"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                className="bg-indigo-600 text-white hover:bg-indigo-700"
              >
                Create Ticket
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
