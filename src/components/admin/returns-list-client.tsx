"use client";

import {
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  DollarSign,
  Eye,
  RotateCcw,
  Search,
  X,
} from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { StatusBadge } from "@/components/shared/status-badge";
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
import { useReturns } from "@/context/returns-context";
import {
  canApproveRejectRequestedRma,
  canProcessSimulatedRefund,
  canReceiveAndInspectRma,
  maskEmail,
  shouldMaskCustomerPii,
} from "@/lib/commerce-rules";
import { formatDate, formatMoney, formatStatusLabel } from "@/lib/format";
import type { ReturnStatus } from "@/types/commerce";

const ALL_RETURN_STATUSES: ReturnStatus[] = [
  "requested",
  "approved",
  "rejected",
  "label_issued",
  "in_transit",
  "received",
  "inspected",
  "refund_pending",
  "refunded",
  "exchanged",
  "closed",
];

export function AdminReturnsListSkeleton() {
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

export function AdminReturnsListClient() {
  const { currentUser } = useAuth();
  const { returns } = useReturns();

  const [searchQuery, setSearchQuery] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("all");

  const activeRole = currentUser?.staffRole;
  const maskPii = shouldMaskCustomerPii(activeRole);
  const hasAnyWrite =
    canApproveRejectRequestedRma(activeRole) ||
    canReceiveAndInspectRma(activeRole) ||
    canProcessSimulatedRefund(activeRole);

  const kpis = React.useMemo(() => {
    let requested = 0;
    let awaitingReceiptOrInspection = 0;
    let refundPending = 0;
    let settled = 0;

    for (const rma of returns) {
      if (rma.status === "requested") requested += 1;
      else if (
        rma.status === "approved" ||
        rma.status === "label_issued" ||
        rma.status === "in_transit" ||
        rma.status === "received" ||
        rma.status === "inspected"
      ) {
        awaitingReceiptOrInspection += 1;
      } else if (rma.status === "refund_pending") {
        refundPending += 1;
      } else if (rma.status === "refunded" || rma.status === "exchanged") {
        settled += 1;
      }
    }
    return {
      requested,
      awaitingReceiptOrInspection,
      refundPending,
      settled,
    };
  }, [returns]);

  const filteredReturns = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return returns.filter((rma) => {
      if (statusFilter !== "all" && rma.status !== statusFilter) return false;
      if (q) {
        const haystack =
          `${rma.rmaNumber} ${rma.orderNumber} ${rma.customerName} ${rma.reason}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [returns, statusFilter, searchQuery]);

  return (
    <div className="space-y-6">
      {!hasAnyWrite ? (
        <div className="flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <Eye className="size-4 shrink-0 text-amber-700" />
          <span>
            <strong>Read-Only Returns View:</strong> RMA approvals require
            Support; warehouse receipt &amp; inspection require Fulfillment;
            refund settlement requires Store Manager or Super Admin.
          </span>
        </div>
      ) : null}

      <div className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
          Returns &amp; RMA Queue
        </h1>
        <p className="mt-1 text-sm text-zinc-600">
          Review 30-day customer RMAs, issue return shipping labels, inspect
          returned units for restock, and record simulated refunds.
        </p>
      </div>

      {/* 4 Compact KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-600">
              Requested
            </span>
            <Clock className="size-4 text-amber-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-zinc-900">
            {kpis.requested}
          </p>
          <p className="mt-0.5 text-xs text-zinc-500">
            Awaiting support approval
          </p>
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-600">
              Awaiting Receipt / Inspection
            </span>
            <ClipboardCheck className="size-4 text-sky-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-zinc-900">
            {kpis.awaitingReceiptOrInspection}
          </p>
          <p className="mt-0.5 text-xs text-zinc-500">
            Label issued, transit, or QA check
          </p>
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-600">
              Refund Pending
            </span>
            <DollarSign className="size-4 text-indigo-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-zinc-900">
            {kpis.refundPending}
          </p>
          <p className="mt-0.5 text-xs text-zinc-500">
            Ready for simulated settlement
          </p>
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-600">
              Refunded / Exchanged
            </span>
            <CheckCircle2 className="size-4 text-emerald-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-zinc-900">
            {kpis.settled}
          </p>
          <p className="mt-0.5 text-xs text-zinc-500">
            Completed RMA resolutions
          </p>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-zinc-200 bg-white p-4 shadow-sm md:grid-cols-12">
        <div className="relative md:col-span-7">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search RMA-10012, SM-XXXXXX, or reason..."
            className="h-9 pl-9 pr-8 text-sm"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label="Clear return search"
              className="absolute top-1/2 right-2.5 -translate-y-1/2 text-zinc-400 hover:text-zinc-700"
            >
              <X className="size-3.5" />
            </button>
          ) : null}
        </div>

        <div className="md:col-span-5">
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="h-9 w-full bg-white text-xs">
              <SelectValue placeholder="Filter by Return Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All 11 Return Statuses</SelectItem>
              {ALL_RETURN_STATUSES.map((st) => (
                <SelectItem key={st} value={st}>
                  {formatStatusLabel(st)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {filteredReturns.length === 0 ? (
        <div className="rounded-xl border border-zinc-200 bg-white px-6 py-16 text-center shadow-sm">
          <RotateCcw className="mx-auto size-10 text-zinc-300" />
          <h2 className="mt-3 text-base font-semibold text-zinc-900">
            No return requests match your filters
          </h2>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setSearchQuery("");
              setStatusFilter("all");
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
                    RMA
                  </TableHead>
                  <TableHead className="text-xs font-semibold text-zinc-600">
                    Order
                  </TableHead>
                  <TableHead className="text-xs font-semibold text-zinc-600">
                    Customer
                  </TableHead>
                  <TableHead className="text-xs font-semibold text-zinc-600">
                    Reason
                  </TableHead>
                  <TableHead className="text-xs font-semibold text-zinc-600">
                    Return Status
                  </TableHead>
                  <TableHead className="text-xs font-semibold text-zinc-600">
                    Sim. Refund
                  </TableHead>
                  <TableHead className="text-xs font-semibold text-zinc-600">
                    Requested
                  </TableHead>
                  <TableHead className="px-5 text-right text-xs font-semibold text-zinc-600">
                    Action
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredReturns.map((rma) => (
                  <TableRow
                    key={rma.id}
                    className="border-zinc-200 text-[13px]"
                  >
                    <TableCell className="px-5 font-mono font-semibold text-zinc-900">
                      <Link
                        href={`/admin/returns/${rma.rmaNumber}`}
                        className="hover:text-indigo-600"
                      >
                        {rma.rmaNumber}
                      </Link>
                    </TableCell>
                    <TableCell className="font-mono text-xs font-medium">
                      <Link
                        href={`/admin/orders/${rma.orderNumber}`}
                        className="text-indigo-600 hover:underline"
                      >
                        {rma.orderNumber}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <p className="font-medium text-zinc-900">
                        {rma.customerName}
                      </p>
                      {rma.customerEmail ? (
                        <p className="text-xs text-zinc-500">
                          {maskPii
                            ? maskEmail(rma.customerEmail)
                            : rma.customerEmail}
                        </p>
                      ) : null}
                    </TableCell>
                    <TableCell className="max-w-xs truncate text-xs text-zinc-600">
                      {rma.reason}
                      <span className="ml-1.5 font-mono font-semibold text-zinc-800">
                        ({formatMoney(rma.refundAmountCents)})
                      </span>
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={rma.status} />
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={rma.refundStatus ?? "pending"} />
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs text-zinc-600">
                      {formatDate(rma.createdAt)}
                    </TableCell>
                    <TableCell className="px-5 text-right">
                      <Link
                        href={`/admin/returns/${rma.rmaNumber}`}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-700"
                      >
                        <span>Process</span>
                        <ArrowRight className="size-3" />
                      </Link>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}
    </div>
  );
}
