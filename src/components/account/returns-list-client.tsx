"use client";

import { cn } from "cn";
import { ArrowRight, Plus, RotateCcw, Search, X } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import * as React from "react";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/context/auth-context";
import { useOrders } from "@/context/orders-context";
import { useReturns } from "@/context/returns-context";
import { formatDate, formatMoney } from "@/lib/format";
import { ReturnWizardDialog } from "./return-wizard-dialog";

type ReturnFilterTab = "all" | "active" | "completed" | "closed_rejected";

const FILTER_TABS: { key: ReturnFilterTab; label: string }[] = [
  { key: "all", label: "All" },
  { key: "active", label: "Active" },
  { key: "completed", label: "Refunded / Exchanged" },
  { key: "closed_rejected", label: "Closed / Rejected" },
];

export function ReturnsSkeleton() {
  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="mt-2 h-4 w-80" />
        <div className="mt-5 flex justify-between gap-4">
          <Skeleton className="h-9 w-72 rounded-full" />
          <Skeleton className="h-9 w-64 rounded-lg" />
        </div>
      </div>
      <Skeleton className="h-36 w-full rounded-xl" />
      <Skeleton className="h-36 w-full rounded-xl" />
    </div>
  );
}

export function ReturnsListClient() {
  const searchParams = useSearchParams();
  const startOrderParam = searchParams.get("startOrder")?.trim() ?? "";

  const { currentUser } = useAuth();
  const { getCustomerOrders } = useOrders();
  const { getCustomerReturns, getEligibleOrdersForReturn } = useReturns();

  const [searchQuery, setSearchQuery] = React.useState("");
  const [activeTab, setActiveTab] = React.useState<ReturnFilterTab>("all");
  const [wizardOpen, setWizardOpen] = React.useState(Boolean(startOrderParam));

  const customerOrders = React.useMemo(
    () => (currentUser ? getCustomerOrders(currentUser.email) : []),
    [currentUser, getCustomerOrders]
  );

  const eligibleOrders = React.useMemo(
    () => getEligibleOrdersForReturn(customerOrders),
    [getEligibleOrdersForReturn, customerOrders]
  );

  const customerReturns = React.useMemo(
    () =>
      currentUser
        ? getCustomerReturns(currentUser.id, currentUser.email)
        : [],
    [currentUser, getCustomerReturns]
  );

  const filteredReturns = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return customerReturns.filter((rma) => {
      if (activeTab === "active") {
        if (
          rma.status === "refunded" ||
          rma.status === "exchanged" ||
          rma.status === "closed" ||
          rma.status === "rejected"
        ) {
          return false;
        }
      } else if (activeTab === "completed") {
        if (rma.status !== "refunded" && rma.status !== "exchanged") {
          return false;
        }
      } else if (activeTab === "closed_rejected") {
        if (rma.status !== "closed" && rma.status !== "rejected") {
          return false;
        }
      }

      if (q) {
        const haystack =
          `${rma.rmaNumber} ${rma.orderNumber} ${rma.reason}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });
  }, [customerReturns, activeTab, searchQuery]);

  if (!currentUser) return null;

  return (
    <div className="space-y-6">
      {/* Header & Filter Controls */}
      <div className="space-y-5 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
              Returns &amp; RMAs
            </h1>
            <p className="text-sm text-zinc-600">
              Delivered orders are eligible for a return or exchange within 30
              days of delivery.
            </p>
          </div>

          <Button
            type="button"
            onClick={() => setWizardOpen(true)}
            className="bg-indigo-600 text-white hover:bg-indigo-700"
          >
            <Plus className="size-4" />
            <span>Start a Return</span>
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
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search RMA # or Order #..."
              aria-label="Search returns"
              className="h-9 bg-white pr-9 pl-9 text-sm"
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear search"
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-0.5 text-zinc-400 hover:text-zinc-700"
              >
                <X className="size-3.5" />
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {/* Returns List or Empty State */}
      {filteredReturns.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-zinc-200 bg-white px-6 py-16 text-center shadow-sm">
          <div className="flex size-12 items-center justify-center rounded-full border border-zinc-200 bg-zinc-50 text-zinc-500">
            <RotateCcw className="size-5" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-zinc-900">
            {customerReturns.length === 0
              ? "No return requests yet"
              : "No returns match your filters"}
          </h2>
          <p className="mt-1.5 max-w-md text-sm text-zinc-600">
            Need to return or exchange an item from a delivered order? Start an
            RMA request in three quick steps.
          </p>
          <Button
            type="button"
            onClick={() => setWizardOpen(true)}
            className="mt-6 bg-indigo-600 text-white hover:bg-indigo-700"
          >
            Start a Return
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredReturns.map((rma) => {
            const totalItems = rma.items.reduce(
              (sum, i) => sum + i.quantity,
              0
            );
            return (
              <article
                key={rma.id}
                className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm transition-shadow hover:shadow-md sm:p-6"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <Link
                        href={`/account/returns/${rma.rmaNumber}`}
                        className="font-mono text-base font-semibold text-zinc-900 transition-colors hover:text-indigo-600"
                      >
                        {rma.rmaNumber}
                      </Link>
                      <span className="text-xs text-zinc-400">·</span>
                      <Link
                        href={`/account/orders/${rma.orderNumber}`}
                        className="font-mono text-xs font-medium text-indigo-600 hover:underline"
                      >
                        {rma.orderNumber}
                      </Link>
                      <span className="text-xs text-zinc-400">·</span>
                      <span className="text-xs text-zinc-500">
                        Requested {formatDate(rma.createdAt)}
                      </span>
                    </div>
                    <p className="text-sm text-zinc-700">{rma.reason}</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={rma.status} />
                    {rma.refundStatus ? (
                      <StatusBadge
                        status={rma.refundStatus}
                        label={`Refund: ${rma.refundStatus}`}
                      />
                    ) : null}
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-4 border-t border-zinc-100 pt-4 text-xs">
                  <span className="text-zinc-600">
                    {totalItems} {totalItems === 1 ? "item" : "items"} · Est.
                    simulated refund:{" "}
                    <strong className="font-mono text-zinc-900">
                      {formatMoney(rma.refundAmountCents)}
                    </strong>
                  </span>

                  <Link
                    href={`/account/returns/${rma.rmaNumber}`}
                    className="inline-flex items-center gap-1 font-semibold text-indigo-600 transition-colors hover:text-indigo-700"
                  >
                    <span>View Timeline</span>
                    <ArrowRight className="size-3.5" />
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* 3-Step RMA Wizard Dialog */}
      <ReturnWizardDialog
        open={wizardOpen}
        onOpenChange={setWizardOpen}
        eligibleOrders={eligibleOrders}
        initialOrderNumber={startOrderParam || undefined}
      />
    </div>
  );
}
