const usdFormatter = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const dateFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

/**
 * Formats an integer USD cent value into a localized currency string (e.g. 12999 -> "$129.99").
 */
export function formatMoney(cents: number): string {
  return usdFormatter.format(cents / 100);
}

/**
 * Formats an ISO 8601 UTC timestamp deterministically in UTC (e.g. "Nov 18, 2026").
 */
export function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return dateFormatter.format(date);
}

/**
 * Converts a snake_case status identifier to Title Case (e.g. "in_transit" -> "In Transit").
 */
export function formatStatusLabel(status: string): string {
  return status
    .trim()
    .split(/[_-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(" ");
}

export type SemanticStatusClass =
  | "status-emerald"
  | "status-amber"
  | "status-rose"
  | "status-sky";

const STATUS_BADGE_MAP: Record<string, SemanticStatusClass> = {
  // Emerald: delivered / paid / approved / healthy / resolved
  delivered: "status-emerald",
  completed: "status-emerald",
  paid: "status-emerald",
  fulfilled: "status-emerald",
  approved: "status-emerald",
  refunded: "status-emerald",
  exchanged: "status-emerald",
  processed: "status-emerald",
  resolved: "status-emerald",
  closed: "status-emerald",
  active: "status-emerald",
  success: "status-emerald",
  restock: "status-emerald",
  return_restock: "status-emerald",
  transfer_in: "status-emerald",

  // Amber: pending / processing / awaiting / warning
  pending: "status-amber",
  processing: "status-amber",
  on_hold: "status-amber",
  unpaid: "status-amber",
  partially_refunded: "status-amber",
  unfulfilled: "status-amber",
  partially_returned: "status-amber",
  delayed: "status-amber",
  requested: "status-amber",
  refund_pending: "status-amber",
  pending_customer: "status-amber",
  pending_internal: "status-amber",
  suspended: "status-amber",
  draft: "status-amber",
  rate_limited: "status-amber",
  reserve: "status-amber",
  adjust: "status-amber",

  // Rose: cancelled / failed / rejected / low stock / exception / escalated
  cancelled: "status-rose",
  failed: "status-rose",
  voided: "status-rose",
  returned: "status-rose",
  exception: "status-rose",
  returned_to_sender: "status-rose",
  rejected: "status-rose",
  escalated: "status-rose",
  flagged: "status-rose",
  locked: "status-rose",
  deleted: "status-rose",
  archived: "status-rose",
  low_stock: "status-rose",
  error: "status-rose",
  blocked_guardrail: "status-rose",

  // Sky: in transit / confirmed / authorized / info
  confirmed: "status-sky",
  partially_shipped: "status-sky",
  shipped: "status-sky",
  authorized: "status-sky",
  partially_fulfilled: "status-sky",
  label_created: "status-sky",
  picked_up: "status-sky",
  in_transit: "status-sky",
  out_for_delivery: "status-sky",
  label_issued: "status-sky",
  received: "status-sky",
  inspected: "status-sky",
  open: "status-sky",
  invited: "status-sky",
};

/**
 * Maps any ShopMate Commerce status string across all domain status unions
 * to a Step 1 semantic badge utility class (.status-emerald, .status-amber, .status-rose, .status-sky).
 */
export function getStatusBadgeClass(status: string): SemanticStatusClass {
  return STATUS_BADGE_MAP[status.toLowerCase()] ?? "status-sky";
}
