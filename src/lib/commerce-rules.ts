import type { OrderStatus, StaffRole } from "@/types/commerce";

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
  | "staff"
  | "audit_logs"
  | "settings";

/**
 * Maps each StaffRole to the admin portal modules it is authorized to access.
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
  inventory: ["dashboard", "inventory", "catalog", "fulfillment"],
  fulfillment: ["dashboard", "orders", "fulfillment", "returns", "inventory"],
  support: ["dashboard", "orders", "returns", "customers", "support", "reviews"],
  analyst: ["dashboard", "orders", "inventory", "analytics", "ai_usage", "audit_logs"],
};

export function hasAdminAreaPermission(
  role: StaffRole,
  area: AdminArea
): boolean {
  return ROLE_PERMISSIONS[role].includes(area);
}
