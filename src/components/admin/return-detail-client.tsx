"use client";

import { cn } from "cn";
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardCheck,
  DollarSign,
  Eye,
  Lock,
  PackageCheck,
  Truck,
  XCircle,
} from "lucide-react";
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
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/context/auth-context";
import { useInventory } from "@/context/inventory-context";
import { useReturns } from "@/context/returns-context";
import {
  canApproveRejectRequestedRma,
  canCloseSettledRma,
  canProcessSimulatedRefund,
  canReceiveAndInspectRma,
  maskEmail,
  shouldMaskCustomerPii,
} from "@/lib/commerce-rules";
import { formatDate, formatMoney, formatStatusLabel } from "@/lib/format";
import type { CarrierCode, ReturnStatus } from "@/types/commerce";

const RMA_STEPS: { status: ReturnStatus; label: string }[] = [
  { status: "requested", label: "Requested" },
  { status: "approved", label: "Approved" },
  { status: "label_issued", label: "Label Issued" },
  { status: "in_transit", label: "In Transit" },
  { status: "received", label: "Received" },
  { status: "inspected", label: "Inspected" },
  { status: "refund_pending", label: "Resolution" },
  { status: "refunded", label: "Settled" },
  { status: "closed", label: "Closed" },
];

function resolveRmaStepIndex(status: ReturnStatus): number {
  if (status === "exchanged") return 7;
  if (status === "rejected") return 1;
  const idx = RMA_STEPS.findIndex((s) => s.status === status);
  return idx >= 0 ? idx : 0;
}

export function AdminReturnDetailSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-28 w-full rounded-xl" />
      <Skeleton className="h-24 w-full rounded-xl" />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-8">
          <Skeleton className="h-64 rounded-xl" />
          <Skeleton className="h-64 rounded-xl" />
        </div>
        <div className="space-y-6 lg:col-span-4">
          <Skeleton className="h-48 rounded-xl" />
          <Skeleton className="h-48 rounded-xl" />
        </div>
      </div>
    </div>
  );
}

export function AdminReturnDetailClient({
  rmaNumber,
}: {
  rmaNumber: string;
}) {
  const { currentUser } = useAuth();
  const { warehouses } = useInventory();
  const {
    getReturnByNumber,
    transitionReturnStatus,
    recordReturnInspection,
    processSimulatedRefund,
  } = useReturns();

  const rma = getReturnByNumber(rmaNumber);

  // Stage form states
  const [decisionNote, setDecisionNote] = React.useState("");
  const [labelCarrier, setLabelCarrier] = React.useState<CarrierCode>("UPS");

  const [inspCondition, setInspCondition] = React.useState<
    "resellable" | "damaged" | "not_eligible"
  >("resellable");
  const [inspNotes, setInspNotes] = React.useState("");
  const [restockWarehouseId, setRestockWarehouseId] = React.useState(
    warehouses.find((w) => w.isPrimary)?.id ?? warehouses[0]?.id ?? "wh-ewr"
  );
  const [inspOutcome, setInspOutcome] = React.useState<
    "refund_pending" | "exchanged" | "rejected"
  >("refund_pending");

  const [refundAmountDraft, setRefundAmountDraft] = React.useState<
    string | null
  >(null);
  const [refundNote, setRefundNote] = React.useState("");

  if (!rma) {
    return (
      <div className="rounded-xl border border-zinc-200 bg-white p-12 text-center shadow-sm">
        <h1 className="text-xl font-semibold text-zinc-900">
          Return request not found
        </h1>
        <p className="mt-2 text-sm text-zinc-600">
          We couldn&apos;t locate{" "}
          <span className="font-mono font-semibold text-zinc-900">
            {rmaNumber}
          </span>
          .
        </p>
        <Button
          asChild
          variant="outline"
          className="mt-6 border-zinc-200 text-zinc-700"
        >
          <Link href="/admin/returns">
            <ArrowLeft className="size-4" />
            <span>Back to Returns Queue</span>
          </Link>
        </Button>
      </div>
    );
  }

  const activeRole = currentUser?.staffRole;
  const actorName = currentUser?.fullName ?? "Staff Operator";
  const maskPii = shouldMaskCustomerPii(activeRole);

  const canApproveReject = canApproveRejectRequestedRma(activeRole);
  const canFulfillInspect = canReceiveAndInspectRma(activeRole);
  const canRefund = canProcessSimulatedRefund(activeRole);
  const canClose = canCloseSettledRma(activeRole);
  const refundAmountUsd =
    refundAmountDraft ?? (rma.refundAmountCents / 100).toFixed(2);

  const currentStepIdx = resolveRmaStepIndex(rma.status);
  const activityEvents =
    rma.timeline && rma.timeline.length > 0
      ? rma.timeline
      : [
          {
            id: `rt-seed-${rma.id}`,
            status: rma.status,
            note: rma.resolutionNote || rma.reason,
            actorName: rma.customerName,
            createdAt: rma.updatedAt || rma.createdAt,
          },
        ];

  const handleTransition = async (
    nextStatus: ReturnStatus,
    options?: { note?: string; carrier?: CarrierCode }
  ) => {
    const res = await transitionReturnStatus(rma.rmaNumber, nextStatus, {
      actorName,
      note: options?.note,
      carrier: options?.carrier,
    });
    if (res.ok) {
      setDecisionNote("");
      toast.success(
        `${rma.rmaNumber} moved to ${formatStatusLabel(nextStatus)}`
      );
    } else {
      toast.error(res.error);
    }
  };

  const handleInspectionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await recordReturnInspection(rma.rmaNumber, {
      condition: inspCondition,
      notes: inspNotes,
      outcome: inspOutcome,
      restockWarehouseId:
        inspCondition === "resellable" ? restockWarehouseId : undefined,
      actorName,
    });
    if (res.ok) {
      setInspNotes("");
      toast.success(
        `Inspection recorded → ${formatStatusLabel(res.returnRequest.status)}`,
        {
          description:
            inspCondition === "resellable"
              ? "Resellable items restocked to Inventory Movement Ledger."
              : "Inspection outcome logged cleanly.",
        }
      );
    } else {
      toast.error(res.error);
    }
  };

  const handleRefundAction = async (
    refundStatus: "processed" | "failed" | "cancelled"
  ) => {
    const num = Number(refundAmountUsd);
    const amountCents =
      !Number.isNaN(num) && num >= 0
        ? Math.round(num * 100)
        : rma.refundAmountCents;

    const res = await processSimulatedRefund(rma.rmaNumber, {
      refundStatus,
      amountCents,
      actorName,
      note: refundNote.trim() || undefined,
    });
    if (res.ok) {
      setRefundNote("");
      setRefundAmountDraft(null);
      toast.success(
        `Simulated refund marked ${formatStatusLabel(refundStatus)}`,
        {
          description:
            refundStatus === "processed"
              ? `Order ${rma.orderNumber} payment/fulfillment synced cleanly.`
              : "RMA refund record updated.",
        }
      );
    } else {
      toast.error(res.error);
    }
  };

  return (
    <div className="space-y-6">
      {!canApproveReject && !canFulfillInspect && !canRefund ? (
        <div className="flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <Eye className="size-4 shrink-0 text-amber-700" />
          <span>
            <strong>Read-Only RMA View:</strong> Processing steps are gated by
            role across Support, Fulfillment, and Store Management.
          </span>
        </div>
      ) : null}

      {/* Top Header */}
      <div className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
        <div className="flex items-center gap-2 text-xs text-zinc-500">
          <Link href="/admin" className="hover:text-zinc-900">
            Admin
          </Link>
          <span>/</span>
          <Link href="/admin/returns" className="hover:text-zinc-900">
            Returns
          </Link>
          <span>/</span>
          <span className="font-mono font-medium text-zinc-800">
            {rma.rmaNumber}
          </span>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="font-mono text-2xl font-semibold tracking-tight text-zinc-900">
                {rma.rmaNumber}
              </h1>
              <StatusBadge status={rma.status} />
              <StatusBadge
                status={rma.refundStatus ?? "pending"}
                label={`Sim. Refund: ${formatStatusLabel(rma.refundStatus ?? "pending")}`}
              />
            </div>
            <p className="text-xs text-zinc-500">
              Requested {formatDate(rma.createdAt)} · Linked Order{" "}
              <Link
                href={`/admin/orders/${rma.orderNumber}`}
                className="font-mono font-semibold text-indigo-600 hover:underline"
              >
                {rma.orderNumber}
              </Link>
            </p>
          </div>
        </div>
      </div>

      {/* Visual RMA Progress Bar */}
      <div className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
        {rma.status === "rejected" ? (
          <div className="flex items-center gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-900">
            <XCircle className="size-4 shrink-0 text-rose-600" />
            <span>
              <strong>Return Rejected:</strong>{" "}
              {rma.resolutionNote || "Marked ineligible for return/refund."}
            </span>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-9">
            {RMA_STEPS.map((step, idx) => {
              const reached = idx <= currentStepIdx;
              const isCurrent = idx === currentStepIdx;
              return (
                <div key={step.status} className="space-y-1.5 text-center">
                  <div
                    className={cn(
                      "h-2 w-full rounded-full transition-colors",
                      isCurrent
                        ? "bg-indigo-600"
                        : reached
                          ? "bg-emerald-500"
                          : "bg-zinc-200"
                    )}
                  />
                  <p
                    className={cn(
                      "text-[11px] font-medium",
                      isCurrent
                        ? "font-semibold text-indigo-700"
                        : reached
                          ? "text-zinc-800"
                          : "text-zinc-400"
                    )}
                  >
                    {step.status === "refunded" && rma.status === "exchanged"
                      ? "Exchanged"
                      : step.label}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 2-Column Layout */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Processing Column (8 cols) */}
        <div className="space-y-6 lg:col-span-8">
          {/* Interactive Stage Action Panel */}
          <section className="space-y-4 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-zinc-900">
                Stage Processing Controls
              </h2>
              <StatusBadge status={rma.status} />
            </div>

            {/* Stage 1: requested */}
            {rma.status === "requested" ? (
              canApproveReject ? (
                <div className="space-y-3">
                  <Input
                    value={decisionNote}
                    onChange={(e) => setDecisionNote(e.target.value)}
                    placeholder="Approval or rejection reason (required if rejecting)"
                    className="h-9 text-xs"
                  />
                  <div className="flex flex-wrap gap-2.5">
                    <Button
                      type="button"
                      onClick={() =>
                        handleTransition("approved", {
                          note:
                            decisionNote.trim() ||
                            "Return request approved by support",
                        })
                      }
                      className="bg-indigo-600 text-xs text-white hover:bg-indigo-700"
                    >
                      <CheckCircle2 className="size-3.5" />
                      <span>Approve Return</span>
                    </Button>
                    <Button
                      type="button"
                      variant="destructive"
                      onClick={() => {
                        if (!decisionNote.trim()) {
                          toast.error("Provide a rejection reason first.");
                          return;
                        }
                        handleTransition("rejected", { note: decisionNote });
                      }}
                      className="text-xs"
                    >
                      <XCircle className="size-3.5" />
                      <span>Reject Return</span>
                    </Button>
                  </div>
                </div>
              ) : (
                <p className="flex items-center gap-2 text-xs text-zinc-500">
                  <Lock className="size-3.5" />
                  <span>
                    Approving or rejecting requested RMAs requires Support,
                    Store Manager, or Super Admin access.
                  </span>
                </p>
              )
            ) : null}

            {/* Stage 2: approved -> label_issued */}
            {rma.status === "approved" ? (
              canApproveReject || canFulfillInspect ? (
                <div className="flex flex-wrap items-end gap-3">
                  <div className="w-44 space-y-1.5">
                    <label className="text-xs font-medium text-zinc-700">
                      Return Label Carrier
                    </label>
                    <Select
                      value={labelCarrier}
                      onValueChange={(v) => setLabelCarrier(v as CarrierCode)}
                    >
                      <SelectTrigger className="h-9 bg-white text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="UPS">UPS Return</SelectItem>
                        <SelectItem value="USPS">USPS Return</SelectItem>
                        <SelectItem value="FedEx">FedEx Return</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <Button
                    type="button"
                    onClick={() =>
                      handleTransition("label_issued", {
                        carrier: labelCarrier,
                      })
                    }
                    className="h-9 bg-indigo-600 text-xs text-white hover:bg-indigo-700"
                  >
                    <Truck className="size-3.5" />
                    <span>Issue Prepaid Return Label</span>
                  </Button>
                </div>
              ) : (
                <p className="flex items-center gap-2 text-xs text-zinc-500">
                  <Lock className="size-3.5" />
                  <span>
                    Issuing return labels requires Support, Fulfillment, or
                    Manager permissions.
                  </span>
                </p>
              )
            ) : null}

            {/* Stage 3: label_issued -> in_transit */}
            {rma.status === "label_issued" ? (
              canFulfillInspect || canApproveReject ? (
                <Button
                  type="button"
                  onClick={() =>
                    handleTransition("in_transit", {
                      note: "Customer drop-off scanned by return carrier",
                    })
                  }
                  className="bg-indigo-600 text-xs text-white hover:bg-indigo-700"
                >
                  <Truck className="size-3.5" />
                  <span>Mark Return In Transit (Carrier Scan)</span>
                </Button>
              ) : (
                <p className="flex items-center gap-2 text-xs text-zinc-500">
                  <Lock className="size-3.5" />
                  <span>Requires Fulfillment or Support permissions.</span>
                </p>
              )
            ) : null}

            {/* Stage 4: in_transit -> received */}
            {rma.status === "in_transit" ? (
              canFulfillInspect ? (
                <Button
                  type="button"
                  onClick={() =>
                    handleTransition("received", {
                      note: "Return parcel received at fulfillment receiving dock",
                    })
                  }
                  className="bg-indigo-600 text-xs text-white hover:bg-indigo-700"
                >
                  <PackageCheck className="size-3.5" />
                  <span>Mark Received at Warehouse</span>
                </Button>
              ) : (
                <p className="flex items-center gap-2 text-xs text-zinc-500">
                  <Lock className="size-3.5" />
                  <span>
                    Marking parcels received requires Fulfillment, Store
                    Manager, or Super Admin access.
                  </span>
                </p>
              )
            ) : null}

            {/* Stage 5: received / inspected -> Inspection Form */}
            {rma.status === "received" || rma.status === "inspected" ? (
              canFulfillInspect ? (
                <form onSubmit={handleInspectionSubmit} className="space-y-4">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-zinc-700">
                        Item Inspection Condition
                      </label>
                      <Select
                        value={inspCondition}
                        onValueChange={(v) =>
                          setInspCondition(
                            v as "resellable" | "damaged" | "not_eligible"
                          )
                        }
                      >
                        <SelectTrigger className="h-9 bg-white text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="resellable">
                            Resellable (Restock to Shelf)
                          </SelectItem>
                          <SelectItem value="damaged">
                            Damaged (Quarantine / Salvage)
                          </SelectItem>
                          <SelectItem value="not_eligible">
                            Not Eligible (Wrong / Used Item)
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    {inspCondition === "resellable" ? (
                      <div className="space-y-1.5">
                        <label className="text-xs font-medium text-zinc-700">
                          Restock Warehouse (Inventory Ledger)
                        </label>
                        <Select
                          value={restockWarehouseId}
                          onValueChange={setRestockWarehouseId}
                        >
                          <SelectTrigger className="h-9 bg-white text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {warehouses.map((wh) => (
                              <SelectItem key={wh.id} value={wh.id}>
                                {wh.code} — {wh.city}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    ) : null}
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-zinc-700">
                      Resolution Outcome
                    </label>
                    <Select
                      value={inspOutcome}
                      onValueChange={(v) =>
                        setInspOutcome(
                          v as "refund_pending" | "exchanged" | "rejected"
                        )
                      }
                    >
                      <SelectTrigger className="h-9 bg-white text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="refund_pending">
                          Move to Refund Pending
                        </SelectItem>
                        <SelectItem value="exchanged">
                          Create Exchange / Mark Exchanged
                        </SelectItem>
                        <SelectItem value="rejected">
                          Reject Return After Inspection
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-zinc-700">
                      Inspection Notes <span className="text-rose-600">*</span>
                    </label>
                    <textarea
                      rows={3}
                      value={inspNotes}
                      onChange={(e) => setInspNotes(e.target.value)}
                      placeholder="Document packaging integrity, accessories present, and QA verdict..."
                      className="w-full rounded-md border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/20 focus:outline-none"
                    />
                  </div>

                  <Button
                    type="submit"
                    className="bg-indigo-600 text-xs text-white hover:bg-indigo-700"
                  >
                    <ClipboardCheck className="size-3.5" />
                    <span>Save Inspection &amp; Update RMA</span>
                  </Button>
                </form>
              ) : (
                <p className="flex items-center gap-2 text-xs text-zinc-500">
                  <Lock className="size-3.5" />
                  <span>
                    Warehouse inspection &amp; restocking requires Fulfillment,
                    Store Manager, or Super Admin access.
                  </span>
                </p>
              )
            ) : null}

            {/* Stage 6: refund_pending -> Simulated Refund Record Panel */}
            {rma.status === "refund_pending" ? (
              canRefund ? (
                <div className="space-y-4">
                  <div className="rounded-lg border border-indigo-200 bg-indigo-50/70 px-4 py-3 text-xs text-indigo-950">
                    <strong>Simulated Refund Record Only:</strong> Confirming{" "}
                    <em>Processed</em> updates the RMA and linked order&apos;s
                    simulated payment/fulfillment status with no live payment
                    gateway transfer.
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-zinc-700">
                        Refund Amount (USD)
                      </label>
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        value={refundAmountUsd}
                        onChange={(e) => setRefundAmountDraft(e.target.value)}
                        className="font-mono text-xs"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-zinc-700">
                        Settlement Note (Optional)
                      </label>
                      <Input
                        value={refundNote}
                        onChange={(e) => setRefundNote(e.target.value)}
                        placeholder="Simulated refund batch reference"
                        className="text-xs"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      onClick={() => handleRefundAction("processed")}
                      className="bg-indigo-600 text-xs text-white hover:bg-indigo-700"
                    >
                      <DollarSign className="size-3.5" />
                      <span>Mark Simulated Refund Processed</span>
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => handleRefundAction("failed")}
                      className="border-rose-200 text-xs text-rose-700 hover:bg-rose-50"
                    >
                      Mark Failed
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => handleRefundAction("cancelled")}
                      className="border-zinc-200 text-xs text-zinc-700"
                    >
                      Mark Cancelled
                    </Button>
                  </div>
                </div>
              ) : (
                <p className="flex items-center gap-2 text-xs text-zinc-500">
                  <Lock className="size-3.5" />
                  <span>
                    Settling simulated refunds requires Store Manager or Super
                    Admin access.
                  </span>
                </p>
              )
            ) : null}

            {/* Stage 7: refunded / exchanged / rejected -> Close Return */}
            {rma.status === "refunded" ||
            rma.status === "exchanged" ||
            rma.status === "rejected" ? (
              canClose ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() =>
                    handleTransition("closed", {
                      note: `RMA archived cleanly following ${rma.status} status`,
                    })
                  }
                  className="border-zinc-200 text-xs text-zinc-800 hover:bg-zinc-50"
                >
                  <CheckCircle2 className="size-3.5 text-emerald-600" />
                  <span>Close Return</span>
                </Button>
              ) : null
            ) : null}

            {rma.status === "closed" ? (
              <div className="flex items-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 text-xs text-zinc-600">
                <CheckCircle2 className="size-4 text-emerald-600" />
                <span>This return request is closed and archived.</span>
              </div>
            ) : null}
          </section>

          {/* Returned Items Card */}
          <section className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm">
            <div className="border-b border-zinc-200 px-6 py-4">
              <h2 className="text-base font-semibold text-zinc-900">
                Returned Items ({rma.items.length})
              </h2>
            </div>

            <div className="divide-y divide-zinc-200">
              {rma.items.map((item) => (
                <div
                  key={`${item.orderItemId}-${item.sku}`}
                  className="flex items-center justify-between gap-4 px-6 py-4 text-sm"
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="truncate font-medium text-zinc-900">
                      {item.productName}
                    </p>
                    <p className="font-mono text-xs text-zinc-500">
                      {item.sku} · Qty {item.quantity}
                    </p>
                  </div>
                  <p className="font-mono font-semibold text-zinc-900">
                    {formatMoney(item.unitPriceCents * item.quantity)}
                  </p>
                </div>
              ))}
            </div>
          </section>

          {/* RMA Activity Log */}
          <section className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm">
            <div className="border-b border-zinc-200 px-6 py-4">
              <h2 className="text-base font-semibold text-zinc-900">
                RMA Activity Log
              </h2>
            </div>
            <div className="space-y-4 p-6">
              {[...activityEvents].reverse().map((ev) => (
                <div
                  key={ev.id}
                  className="flex flex-wrap items-start justify-between gap-2 border-l-2 border-indigo-200 pl-4 text-sm"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <StatusBadge status={ev.status} />
                      <span className="text-xs font-medium text-zinc-700">
                        {ev.actorName}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-600">{ev.note}</p>
                  </div>
                  <span className="text-xs text-zinc-500">
                    {formatDate(ev.createdAt)}
                  </span>
                </div>
              ))}
            </div>
          </section>
        </div>

        {/* Right Metadata Sidebar (4 cols) */}
        <aside className="space-y-6 lg:col-span-4">
          {/* Return Summary */}
          <section className="space-y-3 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
            <h2 className="text-base font-semibold text-zinc-900">
              Return Metadata
            </h2>
            <dl className="space-y-2.5 text-xs">
              <div className="flex justify-between gap-2">
                <dt className="text-zinc-500">Customer</dt>
                <dd className="font-medium text-zinc-900">
                  {rma.customerName}
                </dd>
              </div>
              {rma.customerEmail ? (
                <div className="flex justify-between gap-2">
                  <dt className="text-zinc-500">Email</dt>
                  <dd className="text-zinc-700">
                    {maskPii
                      ? maskEmail(rma.customerEmail)
                      : rma.customerEmail}
                  </dd>
                </div>
              ) : null}
              <div className="flex justify-between gap-2">
                <dt className="text-zinc-500">Preferred Resolution</dt>
                <dd className="font-medium text-zinc-800 capitalize">
                  {rma.preferredResolution ?? "refund"}
                </dd>
              </div>
              <div className="border-t border-zinc-100 pt-2">
                <dt className="text-zinc-500">Customer Reason</dt>
                <dd className="mt-1 font-medium text-zinc-800">{rma.reason}</dd>
              </div>
              {rma.customerNotes ? (
                <div>
                  <dt className="text-zinc-500">Customer Notes</dt>
                  <dd className="mt-1 text-zinc-700">{rma.customerNotes}</dd>
                </div>
              ) : null}
            </dl>
          </section>

          {/* Linked Order Card */}
          <section className="space-y-3 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
            <h2 className="text-base font-semibold text-zinc-900">
              Linked Order
            </h2>
            <div className="flex items-center justify-between">
              <span className="font-mono text-sm font-semibold text-zinc-900">
                {rma.orderNumber}
              </span>
              <Button
                asChild
                variant="outline"
                size="xs"
                className="border-zinc-200 text-xs"
              >
                <Link href={`/admin/orders/${rma.orderNumber}`}>
                  Open Order →
                </Link>
              </Button>
            </div>
          </section>

          {/* Simulated Return Label Card */}
          {rma.returnLabel ? (
            <section className="space-y-2.5 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-zinc-900">
                  Return Label
                </h2>
                <Badge
                  variant="outline"
                  className="border-zinc-200 bg-zinc-50 text-[11px]"
                >
                  {rma.returnLabel.carrier}
                </Badge>
              </div>
              <p className="font-mono text-xs font-semibold text-indigo-700">
                {rma.returnLabel.trackingNumber}
              </p>
              <p className="text-xs text-zinc-500">
                To: {rma.returnLabel.destinationWarehouse}
              </p>
              <p className="text-[11px] text-zinc-400">
                Issued {formatDate(rma.returnLabel.issuedAt)}
              </p>
            </section>
          ) : null}

          {/* Inspection & Simulated Refund Summary */}
          <section className="space-y-3 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
            <h2 className="text-base font-semibold text-zinc-900">
              Inspection &amp; Refund Record
            </h2>
            <dl className="space-y-2.5 text-xs">
              <div className="flex justify-between gap-2">
                <dt className="text-zinc-500">Condition</dt>
                <dd className="font-medium text-zinc-800">
                  {rma.inspectionCondition
                    ? formatStatusLabel(rma.inspectionCondition)
                    : "Pending inspection"}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-zinc-500">Simulated Refund Status</dt>
                <dd>
                  <StatusBadge status={rma.refundStatus ?? "pending"} />
                </dd>
              </div>
              <div className="flex justify-between gap-2 border-t border-zinc-100 pt-2">
                <dt className="font-medium text-zinc-700">Refund Amount</dt>
                <dd className="font-mono text-sm font-semibold text-zinc-900">
                  {formatMoney(rma.refundAmountCents)}
                </dd>
              </div>
              {rma.resolutionNote ? (
                <div className="border-t border-zinc-100 pt-2">
                  <dt className="text-zinc-500">Resolution Note</dt>
                  <dd className="mt-1 text-zinc-700">{rma.resolutionNote}</dd>
                </div>
              ) : null}
            </dl>
          </section>
        </aside>
      </div>
    </div>
  );
}
