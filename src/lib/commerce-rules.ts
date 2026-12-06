import type { OrderStatus, ReturnStatus, StaffRole } from "@/types/commerce";

/**
 * Valid order lifecycle transitions enforced across storefront, customer portal, and admin operations.
 */
export const ALLOWED_ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  pending: ["confirmed", "on_hold", "cancelled"],
  confirmed: ["processing", "on_hold", "cancelled"],
  on_hold: ["confirmed", "processing", "cancelled"],
  processing: ["partially_shipped", "shipped", "on_hold", "cancelled"],
  partially_shipped: ["shipped", "delivered", "on_hold"],
  shipped: ["delivered", "completed"],
  delivered: ["completed"],
  completed: [],
  cancelled: [],
};

/**
 * Customers may self-cancel an order only before fulfillment picks/packs it.
 */
export function canCustomerCancelOrder(status: OrderStatus): boolean {
  return status === "pending" || status === "confirmed";
}

export function canTransitionOrderStatus(
  from: OrderStatus,
  to: OrderStatus
): boolean {
  return ALLOWED_ORDER_TRANSITIONS[from].includes(to);
}

/**
 * Full 11-state RMA lifecycle transition table.
 */
export const ALLOWED_RETURN_TRANSITIONS: Record<ReturnStatus, ReturnStatus[]> = {
  requested: ["approved", "rejected"],
  approved: ["label_issued"],
  label_issued: ["in_transit"],
  in_transit: ["received"],
  received: ["inspected"],
  inspected: ["refund_pending", "exchanged", "rejected"],
  refund_pending: ["refunded"],
  refunded: ["closed"],
  exchanged: ["closed"],
  rejected: ["closed"],
  closed: [],
};

export function canTransitionReturnStatus(
  from: ReturnStatus,
  to: ReturnStatus
): boolean {
  return ALLOWED_RETURN_TRANSITIONS[from].includes(to);
}

export type AdminArea =
  | "dashboard"
  | "orders"
  | "fulfillment"
  | "returns"
  | "catalog"
  | "inventory"
  | "customers"
  | "support"
  | "reviews"
  | "cms"
  | "analytics"
  | "ai_usage"
  | "ai_prompts"
  | "staff"
  | "audit_logs"
  | "settings";

/**
 * Maps each StaffRole to the admin portal modules it is authorized to access.
 * - Staff & Roles, Settings, and AI Prompts are restricted to super_admin only.
 * - Analyst receives read-only analytics + masked-PII views across orders, inventory, and customers.
 */
export const ROLE_PERMISSIONS: Record<StaffRole, AdminArea[]> = {
  super_admin: [
    "dashboard",
    "orders",
    "fulfillment",
    "returns",
    "catalog",
    "inventory",
    "customers",
    "support",
    "reviews",
    "cms",
    "analytics",
    "ai_usage",
    "ai_prompts",
    "staff",
    "audit_logs",
    "settings",
  ],
  store_manager: [
    "dashboard",
    "orders",
    "fulfillment",
    "returns",
    "catalog",
    "inventory",
    "customers",
    "support",
    "reviews",
    "cms",
    "analytics",
    "ai_usage",
    "audit_logs",
  ],
  catalog: ["dashboard", "catalog", "reviews", "cms"],
  inventory: ["dashboard", "inventory", "catalog", "fulfillment", "analytics"],
  fulfillment: ["dashboard", "orders", "fulfillment", "returns", "inventory"],
  support: ["dashboard", "orders", "returns", "customers", "support", "reviews"],
  analyst: [
    "dashboard",
    "orders",
    "inventory",
    "customers",
    "analytics",
    "ai_usage",
    "audit_logs",
  ],
};

export interface StaffRoleMeta {
  role: StaffRole;
  label: string;
  description: string;
  badgeClass: string;
}

export const STAFF_ROLE_LIST: StaffRoleMeta[] = [
  {
    role: "super_admin",
    label: "Super Admin",
    description: "Full access including Staff, Settings, and AI Prompts.",
    badgeClass: "border-indigo-200 bg-indigo-50 text-indigo-700",
  },
  {
    role: "store_manager",
    label: "Store Manager",
    description: "Full operations, catalog, support, and analytics access.",
    badgeClass: "border-emerald-200 bg-emerald-50 text-emerald-700",
  },
  {
    role: "catalog",
    label: "Catalog",
    description: "Products, categories, brands, reviews, and CMS.",
    badgeClass: "border-sky-200 bg-sky-50 text-sky-700",
  },
  {
    role: "inventory",
    label: "Inventory",
    description: "Stock levels, warehouses, movements, and catalog SKUs.",
    badgeClass: "border-amber-200 bg-amber-50 text-amber-700",
  },
  {
    role: "fulfillment",
    label: "Fulfillment",
    description: "Orders, shipments, returns, and warehouse inventory.",
    badgeClass: "border-sky-200 bg-sky-50 text-sky-700",
  },
  {
    role: "support",
    label: "Support",
    description: "Orders, returns, customers, support inbox, and moderation.",
    badgeClass: "border-emerald-200 bg-emerald-50 text-emerald-700",
  },
  {
    role: "analyst",
    label: "Analyst (Read-Only)",
    description: "Read-only reporting & metrics with masked customer PII.",
    badgeClass: "border-amber-200 bg-amber-50 text-amber-700",
  },
];

export const STAFF_ROLE_META: Record<StaffRole, StaffRoleMeta> = Object.fromEntries(
  STAFF_ROLE_LIST.map((item) => [item.role, item])
) as Record<StaffRole, StaffRoleMeta>;

export function hasAdminAreaPermission(
  role: StaffRole | undefined,
  area: AdminArea
): boolean {
  if (!role) return false;
  return ROLE_PERMISSIONS[role].includes(area);
}

export function isReadOnlyStaffRole(role?: StaffRole): boolean {
  return role === "analyst";
}

export function canWriteCatalog(role?: StaffRole): boolean {
  return (
    role === "super_admin" ||
    role === "store_manager" ||
    role === "catalog"
  );
}

export function canWriteInventory(role?: StaffRole): boolean {
  return (
    role === "super_admin" ||
    role === "store_manager" ||
    role === "inventory"
  );
}

export function canTransitionOrdersAndShipments(role?: StaffRole): boolean {
  return (
    role === "super_admin" ||
    role === "store_manager" ||
    role === "fulfillment"
  );
}

export function canCancelEligibleOrdersAdmin(role?: StaffRole): boolean {
  return (
    role === "super_admin" ||
    role === "store_manager" ||
    role === "fulfillment" ||
    role === "support"
  );
}

export function canUpdateSimulatedPayments(role?: StaffRole): boolean {
  return role === "super_admin" || role === "store_manager";
}

export function canAddOrderNotes(role?: StaffRole): boolean {
  return (
    role === "super_admin" ||
    role === "store_manager" ||
    role === "support"
  );
}

export function canApproveRejectRequestedRma(role?: StaffRole): boolean {
  return (
    role === "super_admin" ||
    role === "store_manager" ||
    role === "support"
  );
}

export function canReceiveAndInspectRma(role?: StaffRole): boolean {
  return (
    role === "super_admin" ||
    role === "store_manager" ||
    role === "fulfillment"
  );
}

export function canProcessSimulatedRefund(role?: StaffRole): boolean {
  return role === "super_admin" || role === "store_manager";
}

export function canCloseSettledRma(role?: StaffRole): boolean {
  return (
    role === "super_admin" ||
    role === "store_manager" ||
    role === "support"
  );
}

export function canViewCustomersOrTickets(role?: StaffRole): boolean {
  return (
    role === "super_admin" ||
    role === "store_manager" ||
    role === "support" ||
    role === "analyst"
  );
}

export function canWriteCustomersOrTickets(role?: StaffRole): boolean {
  return (
    role === "super_admin" ||
    role === "store_manager" ||
    role === "support"
  );
}

export function canModerateContent(role?: StaffRole): boolean {
  return (
    role === "super_admin" ||
    role === "store_manager" ||
    role === "support" ||
    role === "catalog"
  );
}

export function canEditCmsContent(role?: StaffRole): boolean {
  return (
    role === "super_admin" ||
    role === "store_manager" ||
    role === "catalog"
  );
}

export function canViewReports(role?: StaffRole): boolean {
  return (
    role === "super_admin" ||
    role === "store_manager" ||
    role === "analyst" ||
    role === "inventory"
  );
}

export function canViewAuditLogs(role?: StaffRole): boolean {
  return (
    role === "super_admin" ||
    role === "store_manager" ||
    role === "analyst"
  );
}

export function isSuperAdmin(role?: StaffRole): boolean {
  return role === "super_admin";
}

export function canViewAiUsage(role?: StaffRole): boolean {
  return (
    role === "super_admin" ||
    role === "store_manager" ||
    role === "analyst"
  );
}

export function canEditAiPromptsAndConfig(role?: StaffRole): boolean {
  return role === "super_admin";
}

export function shouldMaskCustomerPii(role?: StaffRole): boolean {
  return role === "analyst";
}

export function maskEmail(email: string): string {
  const trimmed = email.trim();
  const atIdx = trimmed.indexOf("@");
  if (atIdx <= 0) return "***";
  const local = trimmed.slice(0, atIdx);
  const domain = trimmed.slice(atIdx + 1);
  return `${local.charAt(0)}***@${domain}`;
}

export function maskPhone(phone?: string): string {
  if (!phone) return "—";
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 4) return "(***) ***-****";
  return `(***) ***-${digits.slice(-4)}`;
}
