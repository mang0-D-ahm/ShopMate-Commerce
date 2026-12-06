"use client";

import { cn } from "cn";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  ChevronRight,
  Clock,
  Download,
  History,
  Package,
  RotateCcw,
  ShieldCheck,
  Tag,
  Truck,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { toast } from "sonner";
import { StatusBadge } from "@/components/shared/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { useAuth } from "@/context/auth-context";
import { useOrders } from "@/context/orders-context";
import { useReturns } from "@/context/returns-context";
import { PRODUCTS, WAREHOUSES } from "@/data/mock-db";
import { formatDate, formatMoney, formatStatusLabel } from "@/lib/format";
import type {
  ReturnRequest,
  ReturnStatus,
  ReturnTimelineEvent,
} from "@/types/commerce";

const RMA_STEPS: { key: string; label: string }[] = [
  { key: "requested", label: "Requested" },
  { key: "approved", label: "Approved" },
  { key: "label_issued", label: "Label Issued" },
  { key: "in_transit", label: "In Transit" },
  { key: "received", label: "Received" },
  { key: "inspected", label: "Inspected" },
  { key: "refund_pending", label: "Refund / Exchange" },
  { key: "refunded", label: "Completed" },
];

const LABEL_READY_STATUSES = new Set<ReturnStatus>([
  "label_issued",
  "in_transit",
  "received",
  "inspected",
  "refund_pending",
  "refunded",
  "exchanged",
  "closed",
]);

const INSPECTED_STATUSES = new Set<ReturnStatus>([
  "inspected",
  "refund_pending",
  "refunded",
  "exchanged",
  "closed",
]);

function getRmaStepIndex(status: ReturnStatus): number {
  switch (status) {
    case "requested":
      return 0;
    case "approved":
      return 1;
    case "label_issued":
      return 2;
    case "in_transit":
      return 3;
    case "received":
      return 4;
    case "inspected":
      return 5;
    case "refund_pending":
    case "exchanged":
      return 6;
    case "refunded":
    case "closed":
      return 7;
    case "rejected":
    default:
      return -1;
  }
}

function buildSynthesizedTimeline(rma: ReturnRequest): ReturnTimelineEvent[] {
  if (rma.timeline && rma.timeline.length > 0) {
    return rma.timeline;
  }

  const events: ReturnTimelineEvent[] = [
    {
      id: `${rma.id}-t1`,
      status: "requested",
      note: `Return requested: ${rma.reason}`,
      actorName: rma.customerName,
      createdAt: rma.createdAt,
    },
  ];

  const stepIndex = getRmaStepIndex(rma.status);
  if (stepIndex >= 2) {
    events.push({
      id: `${rma.id}-t2`,
      status: "label_issued",
      note: "Prepaid UPS return label issued",
      actorName: "Hannah Kim (Support)",
      createdAt: rma.createdAt,
    });
  }
  if (stepIndex >= 3) {
    events.push({
      id: `${rma.id}-t3`,
      status: "in_transit",
      note: "Return parcel scanned in transit to fulfillment hub",
      actorName: "Carrier Scan",
      createdAt: rma.updatedAt,
    });
  }
  if (stepIndex >= 5) {
    events.push({
      id: `${rma.id}-t4`,
      status: "inspected",
      note: rma.inspectionCondition
        ? `Inspected at warehouse — condition: ${formatStatusLabel(rma.inspectionCondition)}`
        : "Received and inspected by returns team",
      actorName: "Marcus Cole (Fulfillment)",
      createdAt: rma.updatedAt,
    });
  }
  if (stepIndex >= 7) {
    events.push({
      id: `${rma.id}-t5`,
      status: rma.status,
      note:
        rma.resolutionNote ??
        `Simulated refund of ${formatMoney(rma.refundAmountCents)} processed`,
      actorName: "System",
      createdAt: rma.updatedAt,
    });
  }
  if (rma.status === "rejected") {
    events.push({
      id: `${rma.id}-trej`,
      status: "rejected",
      note: rma.resolutionNote ?? "Return request declined after review.",
      actorName: "Hannah Kim (Support)",
      createdAt: rma.updatedAt,
    });
  }

  return events;
}

function resolveProductMeta(variantId: string) {
  for (const product of PRODUCTS) {
    const variant = product.variants.find((v) => v.id === variantId);
    if (variant) {
      const image =
        product.images.find((img) => img.isPrimary) ?? product.images[0];
      return {
        slug: product.slug,
        variantTitle: variant.title,
        imageUrl: image?.url ?? "",
      };
    }
  }
  return { slug: "", variantTitle: "", imageUrl: "" };
}

interface ReturnDetailClientProps {
  rmaNumber: string;
}

export function ReturnDetailClient({ rmaNumber }: ReturnDetailClientProps) {
  const { currentUser } = useAuth();
  const { getReturnByNumber } = useReturns();
  const { getOrderByNumber } = useOrders();

  if (!currentUser) return null;

  const rma = getReturnByNumber(rmaNumber);
  const isAuthorized =
    Boolean(rma) &&
    (rma!.customerId === currentUser.id ||
      rma!.customerEmail?.toLowerCase() === currentUser.email.toLowerCase());

  if (!rma || !isAuthorized) {
    return (
      <div className="rounded-xl border border-zinc-200 bg-white p-10 text-center shadow-sm">
        <div className="mx-auto flex size-12 items-center justify-center rounded-full border border-zinc-200 bg-zinc-50 text-zinc-500">
          <RotateCcw className="size-5" />
        </div>
        <h1 className="mt-4 text-lg font-semibold text-zinc-900">
          Return request not found
        </h1>
        <p className="mt-1.5 text-sm text-zinc-600">
          We couldn&apos;t locate{" "}
          <span className="font-mono font-semibold text-zinc-900">
            {rmaNumber}
          </span>{" "}
          on your account.
        </p>
        <Button asChild variant="outline" className="mt-6 border-zinc-200">
          <Link href="/account/returns">
            <ArrowLeft className="size-4" />
            <span>Back to Returns</span>
          </Link>
        </Button>
      </div>
    );
  }

  const originalOrder = getOrderByNumber(rma.orderNumber);
  const activeStepIndex = getRmaStepIndex(rma.status);
  const timeline = buildSynthesizedTimeline(rma);
  const hasLabel = LABEL_READY_STATUSES.has(rma.status);
  const hasInspection = INSPECTED_STATUSES.has(rma.status);

  const primaryWarehouse = WAREHOUSES[0];
  const simulatedLabel = rma.returnLabel ?? {
    carrier: "UPS" as const,
    trackingNumber: `1Z999RET01${rma.rmaNumber.replace(/[^0-9]/g, "")}`,
    destinationWarehouse: `${primaryWarehouse.code} · ${primaryWarehouse.name} (${primaryWarehouse.city}, ${primaryWarehouse.state})`,
    issuedAt: rma.updatedAt,
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
        <nav
          aria-label="Breadcrumb"
          className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-zinc-500"
        >
          <Link
            href="/account"
            className="transition-colors hover:text-zinc-900"
          >
            Account
          </Link>
          <ChevronRight className="size-3.5 text-zinc-400" />
          <Link
            href="/account/returns"
            className="transition-colors hover:text-zinc-900"
          >
            Returns
          </Link>
          <ChevronRight className="size-3.5 text-zinc-400" />
          <span className="font-mono text-zinc-900">{rma.rmaNumber}</span>
        </nav>

        <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="font-mono text-2xl font-semibold tracking-tight text-zinc-900">
                {rma.rmaNumber}
              </h1>
              <span className="text-xs text-zinc-500">
                Requested {formatDate(rma.createdAt)}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={rma.status} />
              {rma.refundStatus ? (
                <StatusBadge
                  status={rma.refundStatus}
                  label={`Refund: ${formatStatusLabel(rma.refundStatus)}`}
                />
              ) : null}
            </div>
          </div>

          <Button
            asChild
            variant="outline"
            className="border-zinc-200 bg-white text-zinc-900 hover:bg-zinc-50"
          >
            <Link href={`/account/orders/${rma.orderNumber}`}>
              <Package className="size-4 text-indigo-600" />
              <span>View Original Order</span>
            </Link>
          </Button>
        </div>
      </div>

      {/* RMA Lifecycle Progress Stepper */}
      <section className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
        {rma.status === "rejected" ? (
          <div className="flex items-start gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            <AlertCircle className="mt-0.5 size-4 shrink-0 text-rose-600" />
            <div>
              <p className="font-semibold">Return request rejected</p>
              <p className="mt-0.5 text-xs text-rose-700">
                {rma.resolutionNote ??
                  "This return request did not meet eligibility criteria."}
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-xs font-semibold tracking-wide text-zinc-500 uppercase">
              RMA Lifecycle Progress
            </p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
              {RMA_STEPS.map((step, index) => {
                const completed = index <= activeStepIndex;
                const isCurrent = index === activeStepIndex;
                return (
                  <div key={step.key} className="space-y-1.5">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={cn(
                          "flex size-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold transition-colors",
                          completed
                            ? "border-indigo-600 bg-indigo-600 text-white"
                            : "border-zinc-200 bg-zinc-50 text-zinc-400"
                        )}
                      >
                        {completed ? <Check className="size-3" /> : index + 1}
                      </span>
                      <div
                        className={cn(
                          "hidden h-0.5 flex-1 rounded-full lg:block",
                          index < RMA_STEPS.length - 1
                            ? index < activeStepIndex
                              ? "bg-indigo-600"
                              : "bg-zinc-200"
                            : "bg-transparent"
                        )}
                      />
                    </div>
                    <p
                      className={cn(
                        "text-[11px] leading-tight",
                        isCurrent
                          ? "font-semibold text-indigo-600"
                          : completed
                            ? "font-medium text-zinc-900"
                            : "text-zinc-400"
                      )}
                    >
                      {step.label}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* 2-Column Detail Grid */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* Left Column (lg:col-span-8) */}
        <div className="space-y-6 lg:col-span-8">
          {/* Returned Items Card */}
          <section className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm">
            <div className="border-b border-zinc-200 px-6 py-4">
              <h2 className="text-base font-semibold text-zinc-900">
                Returned Items ({rma.items.length})
              </h2>
            </div>

            <div className="divide-y divide-zinc-200 px-6">
              {rma.items.map((item) => {
                const meta = resolveProductMeta(item.variantId);
                const orderItemImage = originalOrder?.items.find(
                  (oi) => oi.id === item.orderItemId
                )?.imageUrl;
                const imgUrl = orderItemImage || meta.imageUrl;
                const href = meta.slug ? `/p/${meta.slug}` : "/search";

                return (
                  <div
                    key={item.orderItemId}
                    className="flex items-center gap-4 py-4"
                  >
                    <Link
                      href={href}
                      className="relative size-16 shrink-0 overflow-hidden rounded-lg border border-zinc-200 bg-zinc-100"
                    >
                      {imgUrl ? (
                        <Image
                          src={imgUrl}
                          alt={item.productName}
                          fill
                          sizes="64px"
                          className="object-cover"
                        />
                      ) : null}
                    </Link>

                    <div className="min-w-0 flex-1">
                      <Link
                        href={href}
                        className="block truncate text-sm font-semibold text-zinc-900 hover:text-indigo-600"
                      >
                        {item.productName}
                      </Link>
                      <p className="mt-0.5 text-xs text-zinc-600">
                        {meta.variantTitle ? `${meta.variantTitle} · ` : ""}
                        <span className="font-mono text-zinc-500">
                          {item.sku}
                        </span>
                      </p>
                      <p className="mt-1 font-mono text-xs text-zinc-500">
                        {item.quantity} × {formatMoney(item.unitPriceCents)}
                      </p>
                    </div>

                    <span className="shrink-0 font-mono text-sm font-semibold text-zinc-900">
                      {formatMoney(item.unitPriceCents * item.quantity)}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-between border-t border-zinc-200 bg-zinc-50/70 px-6 py-4 text-sm">
              <span className="font-medium text-zinc-700">
                Return Merchandise Subtotal
              </span>
              <span className="font-mono text-base font-semibold text-zinc-900">
                {formatMoney(rma.refundAmountCents)}
              </span>
            </div>
          </section>

          {/* Status Activity Timeline Card */}
          <section className="space-y-4 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
            <div className="flex items-center gap-2">
              <History className="size-4 text-indigo-600" />
              <h2 className="text-base font-semibold text-zinc-900">
                Status Activity Timeline
              </h2>
            </div>

            <ol className="space-y-4">
              {timeline.map((event, idx) => (
                <li key={event.id} className="flex gap-3">
                  <div className="flex flex-col items-center">
                    <span
                      className={cn(
                        "mt-1.5 size-2.5 shrink-0 rounded-full",
                        event.status === "rejected"
                          ? "bg-rose-600"
                          : idx === timeline.length - 1
                            ? "bg-indigo-600 ring-4 ring-indigo-50"
                            : "bg-zinc-300"
                      )}
                    />
                    {idx < timeline.length - 1 ? (
                      <span className="mt-1 w-px flex-1 bg-zinc-200" />
                    ) : null}
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <StatusBadge status={event.status} />
                        <span className="text-xs text-zinc-500">
                          by {event.actorName}
                        </span>
                      </div>
                      <span className="font-mono text-[11px] text-zinc-500">
                        {formatDate(event.createdAt)}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-700">{event.note}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>
        </div>

        {/* Right Column (lg:col-span-4) */}
        <aside className="space-y-6 lg:col-span-4">
          {/* Return Shipping Label Card */}
          <div className="space-y-4 rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
            <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-zinc-700 uppercase">
              <Tag className="size-3.5 text-indigo-600" />
              <span>Return Shipping Label</span>
            </div>

            {hasLabel ? (
              <div className="space-y-3">
                <div className="space-y-2 rounded-lg border border-zinc-200 bg-zinc-50/70 p-3.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-zinc-500">Carrier</span>
                    <Badge
                      variant="outline"
                      className="border-zinc-200 bg-white font-mono text-[11px] font-semibold"
                    >
                      <Truck className="size-3 text-indigo-600" />
                      {simulatedLabel.carrier}
                    </Badge>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-zinc-500">Tracking</span>
                    <span className="truncate font-mono font-semibold text-zinc-900">
                      {simulatedLabel.trackingNumber}
                    </span>
                  </div>
                  <div className="pt-1">
                    <p className="text-[11px] text-zinc-500">Return To</p>
                    <p className="font-medium text-zinc-900">
                      {simulatedLabel.destinationWarehouse}
                    </p>
                  </div>
                </div>

                <Button
                  type="button"
                  variant="outline"
                  onClick={() =>
                    toast.success("Return label downloaded (Simulated)", {
                      description: `${simulatedLabel.carrier} · ${simulatedLabel.trackingNumber}`,
                    })
                  }
                  className="w-full border-zinc-200"
                >
                  <Download className="size-4 text-indigo-600" />
                  <span>Download Return Label (Simulated)</span>
                </Button>
              </div>
            ) : (
              <div className="flex items-start gap-2.5 rounded-lg border border-zinc-200 bg-zinc-50/70 p-3.5 text-xs text-zinc-600">
                <Clock className="mt-0.5 size-4 shrink-0 text-amber-600" />
                <span>
                  Label will appear once issued by our support &amp; returns
                  team.
                </span>
              </div>
            )}
          </div>

          {/* Inspection & Refund Summary Card */}
          <div className="space-y-3.5 rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
            <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-zinc-700 uppercase">
              <ShieldCheck className="size-3.5 text-indigo-600" />
              <span>Inspection &amp; Refund Summary</span>
            </div>

            <div className="space-y-2 text-xs">
              <div>
                <p className="text-zinc-500">Reason</p>
                <p className="mt-0.5 font-medium text-zinc-900">{rma.reason}</p>
              </div>

              {rma.customerNotes || rma.items[0]?.reasonDetail ? (
                <div>
                  <p className="text-zinc-500">Notes</p>
                  <p className="mt-0.5 text-zinc-700">
                    {rma.customerNotes || rma.items[0]?.reasonDetail}
                  </p>
                </div>
              ) : null}

              {hasInspection && rma.inspectionCondition ? (
                <div className="flex items-center justify-between pt-1">
                  <span className="text-zinc-500">Inspection Condition</span>
                  <Badge
                    variant="outline"
                    className="border-emerald-200 bg-emerald-50 text-[11px] font-medium text-emerald-700"
                  >
                    {rma.inspectionCondition === "unopened" ||
                    rma.inspectionCondition === "like_new"
                      ? `Resellable (${formatStatusLabel(rma.inspectionCondition)})`
                      : formatStatusLabel(rma.inspectionCondition)}
                  </Badge>
                </div>
              ) : null}
            </div>

            <Separator />

            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-zinc-600">Simulated Refund Status</span>
                <StatusBadge status={rma.refundStatus ?? "pending"} />
              </div>
              <div className="flex items-center justify-between text-sm">
                <span className="font-medium text-zinc-700">Refund Amount</span>
                <span className="font-mono font-semibold text-zinc-900">
                  {formatMoney(rma.refundAmountCents)}
                </span>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
