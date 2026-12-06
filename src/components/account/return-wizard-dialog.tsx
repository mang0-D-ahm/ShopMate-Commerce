"use client";

import { cn } from "cn";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  Minus,
  PackageCheck,
  Plus,
  RotateCcw,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { useAuth } from "@/context/auth-context";
import {
  type EligibleReturnOrder,
  useReturns,
} from "@/context/returns-context";
import { formatDate, formatMoney } from "@/lib/format";

const RETURN_REASONS = [
  "Wrong size",
  "Defective or damaged",
  "Not as described",
  "Wrong item received",
  "Missing parts or accessories",
  "Arrived too late",
  "Ordered by mistake",
  "No longer needed",
] as const;

interface ReturnWizardDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  eligibleOrders: EligibleReturnOrder[];
  initialOrderNumber?: string;
}

export function ReturnWizardDialog({
  open,
  onOpenChange,
  eligibleOrders,
  initialOrderNumber,
}: ReturnWizardDialogProps) {
  const router = useRouter();
  const { currentUser } = useAuth();
  const { createReturnRequest } = useReturns();

  const matchedInitialOrder = React.useMemo(() => {
    if (!initialOrderNumber) return null;
    return (
      eligibleOrders.find(
        (entry) =>
          entry.order.orderNumber.toUpperCase() ===
          initialOrderNumber.trim().toUpperCase()
      ) ?? null
    );
  }, [eligibleOrders, initialOrderNumber]);

  const [step, setStep] = React.useState<1 | 2 | 3>(1);
  const [selectedOrderNumber, setSelectedOrderNumber] = React.useState<string>(
    matchedInitialOrder?.order.orderNumber ??
      eligibleOrders[0]?.order.orderNumber ??
      ""
  );
  const [selectedQuantities, setSelectedQuantities] = React.useState<
    Record<string, number>
  >({});
  const [reason, setReason] = React.useState<string>("");
  const [resolution, setResolution] = React.useState<"refund" | "exchange">(
    "refund"
  );
  const [customerNotes, setCustomerNotes] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);

  // Sync wizard defaults whenever opened
  const prevOpenRef = React.useRef(false);
  React.useEffect(() => {
    if (open && !prevOpenRef.current) {
      const targetOrder =
        matchedInitialOrder ?? eligibleOrders[0] ?? null;
      const timer = window.setTimeout(() => {
        setStep(1);
        setSelectedOrderNumber(targetOrder?.order.orderNumber ?? "");
        const defaults: Record<string, number> = {};
        if (targetOrder && targetOrder.eligibleItems.length === 1) {
          defaults[targetOrder.eligibleItems[0].orderItem.id] = 1;
        }
        setSelectedQuantities(defaults);
        setReason("");
        setResolution("refund");
        setCustomerNotes("");
        setError(null);
      }, 0);
      prevOpenRef.current = open;
      return () => window.clearTimeout(timer);
    }
    prevOpenRef.current = open;
  }, [open, matchedInitialOrder, eligibleOrders]);

  const activeEligibleOrder =
    eligibleOrders.find(
      (entry) => entry.order.orderNumber === selectedOrderNumber
    ) ?? null;

  const selectedItems = React.useMemo(() => {
    if (!activeEligibleOrder) return [];
    return activeEligibleOrder.eligibleItems
      .filter((entry) => (selectedQuantities[entry.orderItem.id] ?? 0) > 0)
      .map((entry) => ({
        orderItem: entry.orderItem,
        quantity: Math.min(
          selectedQuantities[entry.orderItem.id] ?? 0,
          entry.remainingQuantity
        ),
      }));
  }, [activeEligibleOrder, selectedQuantities]);

  const estimatedRefundCents = selectedItems.reduce(
    (sum, item) => sum + item.orderItem.unitPriceCents * item.quantity,
    0
  );

  const toggleItemSelection = (orderItemId: string, maxQty: number) => {
    setSelectedQuantities((prev) => {
      const current = prev[orderItemId] ?? 0;
      return {
        ...prev,
        [orderItemId]: current > 0 ? 0 : Math.min(1, maxQty),
      };
    });
    if (error) setError(null);
  };

  const setItemQty = (orderItemId: string, nextQty: number, maxQty: number) => {
    const clamped = Math.max(1, Math.min(nextQty, maxQty));
    setSelectedQuantities((prev) => ({
      ...prev,
      [orderItemId]: clamped,
    }));
  };

  const handleSelectOrder = (orderNumber: string) => {
    setSelectedOrderNumber(orderNumber);
    const chosen = eligibleOrders.find(
      (e) => e.order.orderNumber === orderNumber
    );
    const defaults: Record<string, number> = {};
    if (chosen && chosen.eligibleItems.length === 1) {
      defaults[chosen.eligibleItems[0].orderItem.id] = 1;
    }
    setSelectedQuantities(defaults);
    setError(null);
  };

  const handleNext = () => {
    setError(null);
    if (step === 1) {
      if (!activeEligibleOrder) {
        setError("Select an eligible delivered order to continue.");
        return;
      }
      setStep(2);
      return;
    }
    if (step === 2) {
      if (selectedItems.length === 0) {
        setError("Select at least one item to return.");
        return;
      }
      if (!reason) {
        setError("Please choose a return reason.");
        return;
      }
      setStep(3);
    }
  };

  const handleSubmit = async () => {
    if (!currentUser || !activeEligibleOrder) return;
    setError(null);

    const result = await createReturnRequest({
      order: activeEligibleOrder.order,
      customerId: currentUser.id,
      customerName: currentUser.fullName,
      customerEmail: currentUser.email,
      items: selectedItems,
      reason,
      preferredResolution: resolution,
      customerNotes,
    });

    if (!result.ok) {
      setError(result.error);
      return;
    }

    toast.success(`Return ${result.returnRequest.rmaNumber} submitted`, {
      description: `Requested for order ${result.returnRequest.orderNumber}`,
    });
    onOpenChange(false);
    router.push(`/account/returns/${result.returnRequest.rmaNumber}`);
  };

  const stepLabels = [
    { num: 1, title: "Select Order" },
    { num: 2, title: "Items & Reason" },
    { num: 3, title: "Review & Submit" },
  ] as const;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto bg-white p-6 sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg font-semibold text-zinc-900">
            <RotateCcw className="size-4 text-indigo-600" />
            <span>Start a Return (RMA)</span>
          </DialogTitle>
          <DialogDescription className="text-xs text-zinc-500">
            Delivered orders are eligible within 30 days of delivery.
          </DialogDescription>
        </DialogHeader>

        {/* Stepper Header */}
        <div className="grid grid-cols-3 gap-2 rounded-lg border border-zinc-200 bg-zinc-50 p-2">
          {stepLabels.map((s) => {
            const active = step === s.num;
            const completed = step > s.num;
            return (
              <div
                key={s.num}
                className={cn(
                  "flex items-center gap-2 rounded-md px-2.5 py-1.5 text-xs font-medium",
                  active
                    ? "bg-white text-indigo-600 shadow-2xs ring-1 ring-zinc-200"
                    : completed
                      ? "text-emerald-700"
                      : "text-zinc-500"
                )}
              >
                <span
                  className={cn(
                    "flex size-5 shrink-0 items-center justify-center rounded-full font-mono text-[11px] font-semibold",
                    active
                      ? "bg-indigo-600 text-white"
                      : completed
                        ? "bg-emerald-600 text-white"
                        : "bg-zinc-200 text-zinc-600"
                  )}
                >
                  {completed ? <Check className="size-3" /> : s.num}
                </span>
                <span className="truncate">{s.title}</span>
              </div>
            );
          })}
        </div>

        {error ? (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0 text-rose-600" />
            <span>{error}</span>
          </div>
        ) : null}

        {/* Step 1: Select Eligible Order */}
        {step === 1 ? (
          <div className="space-y-3">
            {initialOrderNumber && !matchedInitialOrder ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800">
                Order{" "}
                <span className="font-mono font-semibold">
                  {initialOrderNumber}
                </span>{" "}
                is not eligible for a new return (it must be in Delivered status
                within 30 days with remaining returnable items).
              </div>
            ) : null}

            {eligibleOrders.length === 0 ? (
              <div className="rounded-lg border border-zinc-200 bg-zinc-50/70 p-6 text-center">
                <PackageCheck className="mx-auto size-7 text-zinc-400" />
                <p className="mt-3 text-sm font-semibold text-zinc-900">
                  No eligible delivered orders found
                </p>
                <p className="mt-1 text-xs text-zinc-600">
                  Orders become eligible for returns once marked Delivered and
                  within our 30-day return window.
                </p>
                <Button
                  asChild
                  variant="outline"
                  size="sm"
                  className="mt-4"
                  onClick={() => onOpenChange(false)}
                >
                  <Link href="/account/orders">View Your Orders</Link>
                </Button>
              </div>
            ) : (
              <div className="space-y-2.5">
                {eligibleOrders.map((entry) => {
                  const selected =
                    entry.order.orderNumber === selectedOrderNumber;
                  const returnableCount = entry.eligibleItems.reduce(
                    (sum, item) => sum + item.remainingQuantity,
                    0
                  );
                  return (
                    <button
                      key={entry.order.id}
                      type="button"
                      onClick={() =>
                        handleSelectOrder(entry.order.orderNumber)
                      }
                      className={cn(
                        "flex w-full items-center justify-between gap-4 rounded-lg border p-4 text-left transition-all",
                        selected
                          ? "border-indigo-600 bg-indigo-50/50 shadow-2xs"
                          : "border-zinc-200 bg-white hover:border-zinc-300 hover:bg-zinc-50"
                      )}
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-sm font-semibold text-zinc-900">
                            {entry.order.orderNumber}
                          </span>
                          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                            {entry.daysRemaining} days left
                          </span>
                        </div>
                        <p className="text-xs text-zinc-600">
                          Delivered {formatDate(entry.deliveredAt)} ·{" "}
                          {returnableCount} returnable{" "}
                          {returnableCount === 1 ? "item" : "items"}
                        </p>
                      </div>
                      <span className="font-mono text-sm font-semibold text-zinc-900">
                        {formatMoney(entry.order.totalCents)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ) : null}

        {/* Step 2: Select Items, Reason & Resolution */}
        {step === 2 && activeEligibleOrder ? (
          <div className="space-y-5">
            <div className="space-y-2.5">
              <p className="text-xs font-semibold tracking-wide text-zinc-700 uppercase">
                Select Items from {activeEligibleOrder.order.orderNumber}
              </p>
              <div className="divide-y divide-zinc-200 rounded-lg border border-zinc-200">
                {activeEligibleOrder.eligibleItems.map(
                  ({ orderItem, remainingQuantity }) => {
                    const qty = selectedQuantities[orderItem.id] ?? 0;
                    const checked = qty > 0;
                    return (
                      <div
                        key={orderItem.id}
                        className="flex items-center gap-3 p-3.5"
                      >
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={checked}
                          onClick={() =>
                            toggleItemSelection(orderItem.id, remainingQuantity)
                          }
                          className={cn(
                            "flex size-4.5 shrink-0 items-center justify-center rounded border transition-colors",
                            checked
                              ? "border-indigo-600 bg-indigo-600 text-white"
                              : "border-zinc-300 bg-white"
                          )}
                        >
                          {checked ? <Check className="size-3" /> : null}
                        </button>

                        <div className="relative size-12 shrink-0 overflow-hidden rounded-md border border-zinc-200 bg-zinc-50">
                          <Image
                            src={orderItem.imageUrl}
                            alt={orderItem.productName}
                            fill
                            sizes="48px"
                            className="object-cover"
                          />
                        </div>

                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-zinc-900">
                            {orderItem.productName}
                          </p>
                          <p className="text-xs text-zinc-500">
                            {orderItem.variantTitle} ·{" "}
                            <span className="font-mono">
                              {formatMoney(orderItem.unitPriceCents)}
                            </span>
                          </p>
                        </div>

                        {checked && remainingQuantity > 1 ? (
                          <div className="inline-flex h-8 items-center rounded-md border border-zinc-200 bg-zinc-50">
                            <button
                              type="button"
                              onClick={() =>
                                setItemQty(
                                  orderItem.id,
                                  qty - 1,
                                  remainingQuantity
                                )
                              }
                              aria-label="Decrease return quantity"
                              className="flex h-full w-7 items-center justify-center text-zinc-600 hover:text-zinc-900"
                            >
                              <Minus className="size-3" />
                            </button>
                            <span className="min-w-6 text-center font-mono text-xs font-semibold">
                              {qty}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setItemQty(
                                  orderItem.id,
                                  qty + 1,
                                  remainingQuantity
                                )
                              }
                              aria-label="Increase return quantity"
                              className="flex h-full w-7 items-center justify-center text-zinc-600 hover:text-zinc-900"
                            >
                              <Plus className="size-3" />
                            </button>
                          </div>
                        ) : (
                          <span className="font-mono text-xs text-zinc-500">
                            Qty {checked ? qty : remainingQuantity}
                          </span>
                        )}
                      </div>
                    );
                  }
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="rma-reason"
                className="text-xs font-medium text-zinc-700"
              >
                Return Reason <span className="text-rose-600">*</span>
              </label>
              <Select
                value={reason}
                onValueChange={(value) => {
                  setReason(value);
                  if (error) setError(null);
                }}
              >
                <SelectTrigger id="rma-reason" className="h-10 w-full bg-white">
                  <SelectValue placeholder="Select a reason..." />
                </SelectTrigger>
                <SelectContent className="bg-white">
                  {RETURN_REASONS.map((opt) => (
                    <SelectItem key={opt} value={opt}>
                      {opt}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <span className="text-xs font-medium text-zinc-700">
                Preferred Resolution
              </span>
              <div className="grid grid-cols-2 gap-2 rounded-lg border border-zinc-200 bg-zinc-50 p-1">
                <button
                  type="button"
                  onClick={() => setResolution("refund")}
                  className={cn(
                    "rounded-md px-3 py-2 text-xs font-medium transition-all",
                    resolution === "refund"
                      ? "bg-white text-indigo-600 shadow-xs ring-1 ring-zinc-200"
                      : "text-zinc-600 hover:text-zinc-900"
                  )}
                >
                  Refund (Simulated)
                </button>
                <button
                  type="button"
                  onClick={() => setResolution("exchange")}
                  className={cn(
                    "rounded-md px-3 py-2 text-xs font-medium transition-all",
                    resolution === "exchange"
                      ? "bg-white text-indigo-600 shadow-xs ring-1 ring-zinc-200"
                      : "text-zinc-600 hover:text-zinc-900"
                  )}
                >
                  Exchange
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="rma-notes"
                className="text-xs font-medium text-zinc-700"
              >
                Additional Notes <span className="text-zinc-400">(optional)</span>
              </label>
              <textarea
                id="rma-notes"
                rows={3}
                value={customerNotes}
                onChange={(e) => setCustomerNotes(e.target.value)}
                placeholder="Describe item condition or preferred exchange variant..."
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus-visible:border-indigo-600 focus-visible:ring-2 focus-visible:ring-indigo-600/20 focus-visible:outline-none"
              />
            </div>
          </div>
        ) : null}

        {/* Step 3: Review & Submit */}
        {step === 3 && activeEligibleOrder ? (
          <div className="space-y-4">
            <div className="space-y-3 rounded-lg border border-zinc-200 bg-zinc-50/70 p-4 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-xs text-zinc-500">Order</span>
                <span className="font-mono font-semibold text-zinc-900">
                  {activeEligibleOrder.order.orderNumber}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-zinc-500">Return Reason</span>
                <span className="text-xs font-medium text-zinc-900">
                  {reason}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-zinc-500">Resolution</span>
                <span className="text-xs font-medium text-zinc-900">
                  {resolution === "exchange" ? "Exchange" : "Refund (Simulated)"}
                </span>
              </div>
              <Separator />
              <div className="space-y-2">
                {selectedItems.map(({ orderItem, quantity }) => (
                  <div
                    key={orderItem.id}
                    className="flex items-center justify-between text-xs"
                  >
                    <span className="truncate pr-2 text-zinc-700">
                      {quantity}× {orderItem.productName}
                    </span>
                    <span className="shrink-0 font-mono font-semibold text-zinc-900">
                      {formatMoney(orderItem.unitPriceCents * quantity)}
                    </span>
                  </div>
                ))}
              </div>
              <Separator />
              <div className="flex items-center justify-between">
                <span className="font-semibold text-zinc-900">
                  Estimated Refund Total
                </span>
                <span className="font-mono text-base font-semibold text-indigo-600">
                  {formatMoney(estimatedRefundCents)}
                </span>
              </div>
            </div>

            <p className="rounded-lg border border-zinc-200 bg-white px-3.5 py-2.5 text-xs text-zinc-500">
              Refunds are recorded as simulated status updates in v1 — no live
              payment movement occurs.
            </p>
          </div>
        ) : null}

        <DialogFooter className="gap-2 bg-transparent px-0 pt-2 pb-0">
          {step > 1 ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setError(null);
                setStep((prev) => (prev === 3 ? 2 : 1));
              }}
            >
              <ArrowLeft className="size-3.5" />
              <span>Back</span>
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
          )}

          {step < 3 ? (
            <Button
              type="button"
              onClick={handleNext}
              disabled={eligibleOrders.length === 0}
              className="bg-indigo-600 text-white hover:bg-indigo-700"
            >
              <span>Continue</span>
              <ArrowRight className="size-3.5" />
            </Button>
          ) : (
            <Button
              type="button"
              onClick={handleSubmit}
              className="bg-indigo-600 text-white hover:bg-indigo-700"
            >
              <span>Submit Return Request</span>
              <Check className="size-3.5" />
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
