"use client";

import { ArrowRight, Eye, Search, Users, X } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import * as React from "react";
import { RestrictedAccessCard } from "@/components/admin/restricted-access-card";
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
import { useContent } from "@/context/content-context";
import { useOrders } from "@/context/orders-context";
import { useTickets } from "@/context/tickets-context";
import {
  canViewCustomersOrTickets,
  canWriteCustomersOrTickets,
  maskEmail,
  shouldMaskCustomerPii,
} from "@/lib/commerce-rules";
import { formatDate, formatMoney } from "@/lib/format";

export function CustomersListSkeleton() {
  return (
    <div className="space-y-5">
      <Skeleton className="h-24 w-full rounded-xl" />
      <Skeleton className="h-14 w-full rounded-xl" />
      <Skeleton className="h-96 w-full rounded-xl" />
    </div>
  );
}

export function CustomersListClient() {
  const searchParams = useSearchParams();
  const initialQuery = searchParams.get("q") ?? "";

  const { currentUser } = useAuth();
  const { customers } = useContent();
  const { getCustomerOrders } = useOrders();
  const { getCustomerTickets } = useTickets();

  const [searchQuery, setSearchQuery] = React.useState(initialQuery);
  const [statusFilter, setStatusFilter] = React.useState("all");

  const activeRole = currentUser?.staffRole;
  const canView = canViewCustomersOrTickets(activeRole);
  const canWrite = canWriteCustomersOrTickets(activeRole);
  const maskPii = shouldMaskCustomerPii(activeRole);

  const filteredCustomers = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return customers.filter((customer) => {
      if (statusFilter !== "all" && customer.status !== statusFilter) {
        return false;
      }
      if (q) {
        const searchableEmail = maskPii
          ? maskEmail(customer.email)
          : customer.email;
        const haystack =
          `${customer.fullName} ${searchableEmail} ${customer.id}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [customers, statusFilter, searchQuery, maskPii]);

  if (!canView) {
    return <RestrictedAccessCard role={activeRole} areaName="Customers 360" />;
  }

  return (
    <div className="space-y-5">
      {!canWrite ? (
        <div className="flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <Eye className="size-4 shrink-0 text-amber-700" />
          <span>
            <strong>Read-Only Analyst View:</strong> Customer emails, phone
            numbers, and street addresses are masked, and account status
            changes are disabled.
          </span>
        </div>
      ) : null}

      <div className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
          Customers
        </h1>
        <p className="mt-1 text-sm text-zinc-600">
          Inspect 360-degree purchase history, lifetime spend, returns, support
          tickets, and account status across{" "}
          <strong className="font-mono text-zinc-900">
            {customers.length}
          </strong>{" "}
          customer accounts.
        </p>
      </div>

      {/* Filter Toolbar */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-zinc-200 bg-white p-4 shadow-sm md:grid-cols-12">
        <div className="relative md:col-span-8">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              maskPii
                ? "Search customer name or ID..."
                : "Search customer name or email..."
            }
            className="h-9 pl-9 pr-8 text-sm"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label="Clear customer search"
              className="absolute top-1/2 right-2.5 -translate-y-1/2 text-zinc-400 hover:text-zinc-700"
            >
              <X className="size-3.5" />
            </button>
          ) : null}
        </div>

        <div className="md:col-span-4">
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="h-9 w-full bg-white text-xs">
              <SelectValue placeholder="Account Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Account Statuses</SelectItem>
              <SelectItem value="active">Active</SelectItem>
              <SelectItem value="suspended">Suspended</SelectItem>
              <SelectItem value="invited">Invited</SelectItem>
              <SelectItem value="locked">Locked</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {filteredCustomers.length === 0 ? (
        <div className="rounded-xl border border-zinc-200 bg-white px-6 py-16 text-center shadow-sm">
          <Users className="mx-auto size-10 text-zinc-300" />
          <h2 className="mt-3 text-base font-semibold text-zinc-900">
            No customers match your filters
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
                    Customer
                  </TableHead>
                  <TableHead className="text-xs font-semibold text-zinc-600">
                    Email
                  </TableHead>
                  <TableHead className="text-xs font-semibold text-zinc-600">
                    Status
                  </TableHead>
                  <TableHead className="text-right text-xs font-semibold text-zinc-600">
                    Orders
                  </TableHead>
                  <TableHead className="text-right text-xs font-semibold text-zinc-600">
                    Lifetime Value
                  </TableHead>
                  <TableHead className="text-right text-xs font-semibold text-zinc-600">
                    Open Tickets
                  </TableHead>
                  <TableHead className="text-xs font-semibold text-zinc-600">
                    Joined
                  </TableHead>
                  <TableHead className="px-5 text-right text-xs font-semibold text-zinc-600">
                    Action
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredCustomers.map((cust) => {
                  const custOrders = getCustomerOrders(cust.email);
                  const ltvCents = custOrders
                    .filter((o) => o.status !== "cancelled")
                    .reduce((sum, o) => sum + o.totalCents, 0);
                  const openTickets = getCustomerTickets(
                    cust.id,
                    cust.email
                  ).filter(
                    (t) => t.status !== "resolved" && t.status !== "closed"
                  ).length;

                  return (
                    <TableRow
                      key={cust.id}
                      className="border-zinc-200 text-[13px]"
                    >
                      <TableCell className="px-5 font-medium text-zinc-900">
                        <Link
                          href={`/admin/customers/${cust.id}`}
                          className="hover:text-indigo-600"
                        >
                          {cust.fullName}
                        </Link>
                      </TableCell>
                      <TableCell className="text-xs text-zinc-600">
                        {maskPii ? maskEmail(cust.email) : cust.email}
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={cust.status} />
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs text-zinc-700">
                        {custOrders.length}
                      </TableCell>
                      <TableCell className="text-right font-mono font-semibold text-zinc-900">
                        {formatMoney(ltvCents)}
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs text-zinc-700">
                        {openTickets}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-zinc-600">
                        {formatDate(cust.createdAt)}
                      </TableCell>
                      <TableCell className="px-5 text-right">
                        <Link
                          href={`/admin/customers/${cust.id}`}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-700"
                        >
                          <span>View 360</span>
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
