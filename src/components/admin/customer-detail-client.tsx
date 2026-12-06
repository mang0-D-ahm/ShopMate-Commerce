"use client";

import {
  ArrowLeft,
  CheckCircle2,
  DollarSign,
  Eye,
  LifeBuoy,
  MapPin,
  Package,
  RotateCcw,
  ShieldBan,
  Star,
} from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { toast } from "sonner";
import { RestrictedAccessCard } from "@/components/admin/restricted-access-card";
import { StatusBadge } from "@/components/shared/status-badge";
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
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/context/auth-context";
import { useCatalog } from "@/context/catalog-context";
import { useContent } from "@/context/content-context";
import { useOrders } from "@/context/orders-context";
import { useReturns } from "@/context/returns-context";
import { useTickets } from "@/context/tickets-context";
import { ADDRESSES } from "@/data/mock-db";
import { apiGet, IS_API_MODE } from "@/lib/api-client";
import {
  canViewCustomersOrTickets,
  canWriteCustomersOrTickets,
  maskEmail,
  maskPhone,
  shouldMaskCustomerPii,
} from "@/lib/commerce-rules";
import { formatDate, formatMoney } from "@/lib/format";
import type {
  Address,
  Order,
  ReturnRequest,
  Review,
  SupportTicket,
} from "@/types/commerce";

export function CustomerDetailSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-28 w-full rounded-xl" />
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

export function CustomerDetailClient({ customerId }: { customerId: string }) {
  const { currentUser } = useAuth();
  const { customers, reviews, updateCustomerStatus } = useContent();
  const { products } = useCatalog();
  const { getCustomerOrders } = useOrders();
  const { getCustomerReturns } = useReturns();
  const { getCustomerTickets } = useTickets();

  const [statusDialogOpen, setStatusDialogOpen] = React.useState(false);
  const [statusReason, setStatusReason] = React.useState("");
  const [apiDetail, setApiDetail] = React.useState<{
    addresses: Address[];
    orders: Order[];
    returns: ReturnRequest[];
    tickets: SupportTicket[];
    reviews: Review[];
  } | null>(null);

  React.useEffect(() => {
    if (!IS_API_MODE) return;
    let cancelled = false;
    void apiGet<{
      addresses: Address[];
      orders: Order[];
      returns: ReturnRequest[];
      tickets: SupportTicket[];
      reviews: Review[];
    }>(`/v1/admin/customers/${encodeURIComponent(customerId)}`, {
      realm: "admin",
    })
      .then((res) => {
        if (!cancelled) setApiDetail(res);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [customerId]);

  const activeRole = currentUser?.staffRole;
  const canView = canViewCustomersOrTickets(activeRole);
  const canWrite = canWriteCustomersOrTickets(activeRole);
  const maskPii = shouldMaskCustomerPii(activeRole);

  const customer = React.useMemo(
    () =>
      customers.find(
        (c) =>
          c.id.toLowerCase() === customerId.toLowerCase() ||
          c.email.toLowerCase() === customerId.toLowerCase()
      ) ?? null,
    [customers, customerId]
  );

  const productsById = React.useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products]
  );

  if (!canView) {
    return <RestrictedAccessCard role={activeRole} areaName="Customers 360" />;
  }

  if (!customer) {
    return (
      <div className="rounded-xl border border-zinc-200 bg-white p-12 text-center shadow-sm">
        <h1 className="text-xl font-semibold text-zinc-900">
          Customer not found
        </h1>
        <Button
          asChild
          variant="outline"
          className="mt-6 border-zinc-200 text-zinc-700"
        >
          <Link href="/admin/customers">
            <ArrowLeft className="size-4" />
            <span>Back to Customers</span>
          </Link>
        </Button>
      </div>
    );
  }

  const customerOrders =
    IS_API_MODE && apiDetail
      ? apiDetail.orders
      : getCustomerOrders(customer.email);
  const lifetimeSpendCents = customerOrders
    .filter((o) => o.status !== "cancelled")
    .reduce((sum, o) => sum + o.totalCents, 0);
  const customerReturns =
    IS_API_MODE && apiDetail
      ? apiDetail.returns
      : getCustomerReturns(customer.id, customer.email);
  const customerTickets =
    IS_API_MODE && apiDetail
      ? apiDetail.tickets
      : getCustomerTickets(customer.id, customer.email);
  const customerAddresses =
    IS_API_MODE && apiDetail
      ? apiDetail.addresses
      : ADDRESSES.filter((a) => a.userId === customer.id);
  const customerReviews =
    IS_API_MODE && apiDetail
      ? apiDetail.reviews
      : reviews.filter((r) => r.customerId === customer.id);

  const isSuspendedOrLocked =
    customer.status === "suspended" || customer.status === "locked";
  const nextStatus = isSuspendedOrLocked ? "active" : "suspended";

  const handleConfirmStatusChange = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await updateCustomerStatus(customer.id, nextStatus, statusReason);
    if (res.ok) {
      toast.success(
        nextStatus === "active"
          ? `Reactivated ${customer.fullName}'s account`
          : `Suspended ${customer.fullName}'s account`
      );
      setStatusReason("");
      setStatusDialogOpen(false);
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
            <strong>Read-Only Analyst Mode:</strong> Customer contact PII and
            street addresses are masked.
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
          <Link href="/admin/customers" className="hover:text-zinc-900">
            Customers
          </Link>
          <span>/</span>
          <span className="font-medium text-zinc-800">{customer.fullName}</span>
        </div>

        <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
                {customer.fullName}
              </h1>
              <StatusBadge status={customer.status} />
            </div>
            <p className="text-xs text-zinc-600">
              {maskPii ? maskEmail(customer.email) : customer.email} ·{" "}
              {maskPii
                ? maskPhone(customer.phone)
                : customer.phone || "No phone"}{" "}
              · Joined {formatDate(customer.createdAt)}
            </p>
            {customer.statusReason ? (
              <p className="text-xs text-rose-700">
                Note: {customer.statusReason}
              </p>
            ) : null}
          </div>

          {canWrite ? (
            <Button
              type="button"
              variant={isSuspendedOrLocked ? "outline" : "destructive"}
              size="sm"
              onClick={() => {
                setStatusReason("");
                setStatusDialogOpen(true);
              }}
              className="text-xs"
            >
              {isSuspendedOrLocked ? (
                <>
                  <CheckCircle2 className="size-3.5 text-emerald-600" />
                  <span>Reactivate Account</span>
                </>
              ) : (
                <>
                  <ShieldBan className="size-3.5" />
                  <span>Suspend Account</span>
                </>
              )}
            </Button>
          ) : null}
        </div>
      </div>

      {/* 4 Compact KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-600">
              Lifetime Spend
            </span>
            <DollarSign className="size-4 text-indigo-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-zinc-900">
            {formatMoney(lifetimeSpendCents)}
          </p>
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-600">
              Total Orders
            </span>
            <Package className="size-4 text-sky-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-zinc-900">
            {customerOrders.length}
          </p>
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-600">
              Returns Filed
            </span>
            <RotateCcw className="size-4 text-amber-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-zinc-900">
            {customerReturns.length}
          </p>
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-600">
              Support Tickets
            </span>
            <LifeBuoy className="size-4 text-emerald-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-zinc-900">
            {customerTickets.length}
          </p>
        </div>
      </div>

      {/* Tabbed 360 Activity View */}
      <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm">
        <Tabs defaultValue="orders" className="gap-0">
          <div className="border-b border-zinc-200 px-6 py-3.5">
            <TabsList className="h-auto flex-wrap bg-zinc-100 p-0.5">
              <TabsTrigger value="orders" className="text-xs">
                Orders ({customerOrders.length})
              </TabsTrigger>
              <TabsTrigger value="returns" className="text-xs">
                Returns ({customerReturns.length})
              </TabsTrigger>
              <TabsTrigger value="tickets" className="text-xs">
                Tickets ({customerTickets.length})
              </TabsTrigger>
              <TabsTrigger value="addresses_reviews" className="text-xs">
                Addresses &amp; Reviews (
                {customerAddresses.length + customerReviews.length})
              </TabsTrigger>
            </TabsList>
          </div>

          <TabsContent value="orders">
            {customerOrders.length === 0 ? (
              <p className="px-6 py-12 text-center text-sm text-zinc-500">
                No orders found for this customer.
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow className="bg-zinc-50/70">
                    <TableHead className="px-6 text-xs">Order</TableHead>
                    <TableHead className="text-xs">Placed</TableHead>
                    <TableHead className="text-xs">Status</TableHead>
                    <TableHead className="text-xs">Payment</TableHead>
                    <TableHead className="px-6 text-right text-xs">
                      Total
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {customerOrders.map((order) => (
                    <TableRow key={order.id} className="text-xs">
                      <TableCell className="px-6 font-mono font-semibold">
                        <Link
                          href={`/admin/orders/${order.orderNumber}`}
                          className="text-indigo-600 hover:underline"
                        >
                          {order.orderNumber}
                        </Link>
                      </TableCell>
                      <TableCell className="text-zinc-600">
                        {formatDate(order.createdAt)}
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={order.status} />
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={order.paymentStatus} />
                      </TableCell>
                      <TableCell className="px-6 text-right font-mono font-semibold text-zinc-900">
                        {formatMoney(order.totalCents)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </TabsContent>

          <TabsContent value="returns">
            {customerReturns.length === 0 ? (
              <p className="px-6 py-12 text-center text-sm text-zinc-500">
                No return requests filed.
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow className="bg-zinc-50/70">
                    <TableHead className="px-6 text-xs">RMA</TableHead>
                    <TableHead className="text-xs">Order</TableHead>
                    <TableHead className="text-xs">Reason</TableHead>
                    <TableHead className="text-xs">Status</TableHead>
                    <TableHead className="px-6 text-right text-xs">
                      Refund
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {customerReturns.map((rma) => (
                    <TableRow key={rma.id} className="text-xs">
                      <TableCell className="px-6 font-mono font-semibold">
                        <Link
                          href={`/admin/returns/${rma.rmaNumber}`}
                          className="text-indigo-600 hover:underline"
                        >
                          {rma.rmaNumber}
                        </Link>
                      </TableCell>
                      <TableCell className="font-mono">
                        <Link
                          href={`/admin/orders/${rma.orderNumber}`}
                          className="text-zinc-700 hover:text-indigo-600"
                        >
                          {rma.orderNumber}
                        </Link>
                      </TableCell>
                      <TableCell className="text-zinc-600">
                        {rma.reason}
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={rma.status} />
                      </TableCell>
                      <TableCell className="px-6 text-right font-mono font-semibold">
                        {formatMoney(rma.refundAmountCents)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </TabsContent>

          <TabsContent value="tickets">
            {customerTickets.length === 0 ? (
              <p className="px-6 py-12 text-center text-sm text-zinc-500">
                No support tickets opened.
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow className="bg-zinc-50/70">
                    <TableHead className="px-6 text-xs">Ticket</TableHead>
                    <TableHead className="text-xs">Subject</TableHead>
                    <TableHead className="text-xs">Status</TableHead>
                    <TableHead className="px-6 text-right text-xs">
                      Updated
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {customerTickets.map((t) => (
                    <TableRow key={t.id} className="text-xs">
                      <TableCell className="px-6 font-mono font-semibold">
                        <Link
                          href={`/admin/tickets/${t.id}`}
                          className="text-indigo-600 hover:underline"
                        >
                          {t.ticketNumber}
                        </Link>
                      </TableCell>
                      <TableCell className="font-medium text-zinc-900">
                        <Link
                          href={`/admin/tickets/${t.id}`}
                          className="hover:text-indigo-600"
                        >
                          {t.subject}
                        </Link>
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={t.status} />
                      </TableCell>
                      <TableCell className="px-6 text-right text-zinc-600">
                        {formatDate(t.updatedAt)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </TabsContent>

          <TabsContent value="addresses_reviews" className="space-y-6 p-6">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-900">
                <MapPin className="size-4 text-zinc-500" />
                <span>Saved US Addresses ({customerAddresses.length})</span>
              </h3>
              {customerAddresses.length === 0 ? (
                <p className="mt-2 text-xs text-zinc-500">
                  No addresses on file.
                </p>
              ) : (
                <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
                  {customerAddresses.map((addr) => (
                    <div
                      key={addr.id}
                      className="rounded-lg border border-zinc-200 bg-zinc-50/70 p-4 text-xs text-zinc-700"
                    >
                      <p className="font-semibold text-zinc-900">
                        {addr.label ? `${addr.label} · ` : ""}
                        {addr.fullName}
                      </p>
                      <p className="mt-1">
                        {maskPii
                          ? "Street line masked (Analyst PII protection)"
                          : `${addr.line1}${addr.line2 ? `, ${addr.line2}` : ""}`}
                      </p>
                      <p>
                        {addr.city}, {addr.state}{" "}
                        {maskPii ? "*****" : addr.postalCode}
                      </p>
                      <p className="mt-1 text-zinc-500">
                        {maskPii ? maskPhone(addr.phone) : addr.phone}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="border-t border-zinc-200 pt-5">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-900">
                <Star className="size-4 text-amber-500" />
                <span>Submitted Reviews ({customerReviews.length})</span>
              </h3>
              {customerReviews.length === 0 ? (
                <p className="mt-2 text-xs text-zinc-500">
                  No reviews written yet.
                </p>
              ) : (
                <div className="mt-3 space-y-3">
                  {customerReviews.map((rev) => {
                    const product = productsById.get(rev.productId);
                    return (
                      <div
                        key={rev.id}
                        className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-zinc-200 bg-zinc-50/70 p-4 text-xs"
                      >
                        <div className="space-y-1">
                          <p className="font-semibold text-zinc-900">
                            {rev.title} ({rev.rating}/5)
                          </p>
                          <p className="text-zinc-500">
                            {product?.name ?? rev.productId} ·{" "}
                            {formatDate(rev.createdAt)}
                          </p>
                          <p className="text-zinc-700">{rev.body}</p>
                        </div>
                        <StatusBadge status={rev.status} />
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </TabsContent>
        </Tabs>
      </div>

      {/* Suspend / Reactivate Confirmation Dialog */}
      <Dialog open={statusDialogOpen} onOpenChange={setStatusDialogOpen}>
        <DialogContent className="p-6 sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold text-zinc-900">
              {isSuspendedOrLocked
                ? "Reactivate Customer Account?"
                : "Suspend Customer Account?"}
            </DialogTitle>
            <DialogDescription className="text-xs text-zinc-600">
              {isSuspendedOrLocked
                ? `Restores portal sign-in and checkout access for ${customer.fullName}.`
                : `Prevents ${customer.fullName} from signing in until reactivated.`}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleConfirmStatusChange} className="space-y-4">
            <Input
              value={statusReason}
              onChange={(e) => setStatusReason(e.target.value)}
              placeholder="Audit reason (optional)"
              className="text-xs"
            />
            <DialogFooter className="mt-2 bg-zinc-50 px-6 py-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setStatusDialogOpen(false)}
                className="border-zinc-200"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant={isSuspendedOrLocked ? "default" : "destructive"}
                className={
                  isSuspendedOrLocked
                    ? "bg-indigo-600 text-white hover:bg-indigo-700"
                    : undefined
                }
              >
                Confirm
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
