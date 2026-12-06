// ShopMate Commerce — Core Domain Models & Status Dictionaries
// Conventions:
// - All monetary amounts are stored as integer USD cents (e.g., 1999 = $19.99).
// - All timestamps are ISO 8601 UTC strings (e.g., "2026-11-18T14:30:00Z").

// ---------------------------------------------------------------------------
// Status Union Types
// ---------------------------------------------------------------------------

export type OrderStatus =
  | "pending"
  | "confirmed"
  | "processing"
  | "partially_shipped"
  | "shipped"
  | "delivered"
  | "completed"
  | "cancelled"
  | "on_hold";

export type PaymentStatus =
  | "unpaid"
  | "pending"
  | "authorized"
  | "paid"
  | "failed"
  | "partially_refunded"
  | "refunded"
  | "voided";

export type FulfillmentStatus =
  | "unfulfilled"
  | "partially_fulfilled"
  | "fulfilled"
  | "returned"
  | "partially_returned";

export type ShipmentStatus =
  | "label_created"
  | "picked_up"
  | "in_transit"
  | "out_for_delivery"
  | "delivered"
  | "delayed"
  | "exception"
  | "returned_to_sender";

export type ReturnStatus =
  | "requested"
  | "approved"
  | "rejected"
  | "label_issued"
  | "in_transit"
  | "received"
  | "inspected"
  | "refund_pending"
  | "refunded"
  | "exchanged"
  | "closed";

export type RefundStatus = "pending" | "processed" | "failed" | "cancelled";

export type TicketStatus =
  | "open"
  | "pending_customer"
  | "pending_internal"
  | "escalated"
  | "resolved"
  | "closed";

export type ReviewStatus = "pending" | "approved" | "rejected" | "flagged";

export type UserStatus = "active" | "invited" | "suspended" | "locked" | "deleted";

export type StaffRole =
  | "super_admin"
  | "store_manager"
  | "catalog"
  | "inventory"
  | "fulfillment"
  | "support"
  | "analyst";

export type ProductStatus = "draft" | "active" | "archived";

export type InventoryMovementType =
  | "restock"
  | "reserve"
  | "release"
  | "commit"
  | "adjust"
  | "transfer_in"
  | "transfer_out"
  | "return_restock";

export type CarrierCode = "USPS" | "UPS" | "FedEx" | "DHL";

export type AiSurface = "storefront" | "customer" | "admin";

// ---------------------------------------------------------------------------
// Identity
// ---------------------------------------------------------------------------

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  phone?: string;
  avatarUrl?: string;
  userType: "customer" | "staff";
  status: UserStatus;
  statusReason?: string;
  staffRole?: StaffRole;
  permissions?: string[];
  mfaEnabled?: boolean;
  createdAt: string;
  lastLoginAt?: string;
}

// ---------------------------------------------------------------------------
// Catalog
// ---------------------------------------------------------------------------

export interface Category {
  id: string;
  parentId: string | null;
  slug: string;
  name: string;
  description: string;
  imageUrl: string;
  sortOrder?: number;
}

export interface Brand {
  id: string;
  slug: string;
  name: string;
  description?: string;
  logoUrl?: string;
  websiteUrl?: string;
}

export interface ProductImage {
  id: string;
  url: string;
  alt: string;
  sortOrder: number;
  isPrimary?: boolean;
}

export interface ProductVariant {
  id: string;
  productId: string;
  sku: string;
  title: string;
  priceCents: number;
  compareAtCents?: number;
  weightGrams: number;
  options: Record<string, string>;
  isDefault: boolean;
}

export interface Product {
  id: string;
  categoryId: string;
  brandId: string;
  slug: string;
  name: string;
  shortDesc: string;
  description: string;
  specs: Record<string, string>;
  status: ProductStatus;
  ratingAvg: number;
  ratingCount: number;
  tags: string[];
  images: ProductImage[];
  variants: ProductVariant[];
  isFeatured?: boolean;
  isBestSeller?: boolean;
  isNewArrival?: boolean;
  createdAt: string;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// Inventory
// ---------------------------------------------------------------------------

export interface Warehouse {
  id: string;
  code: string;
  name: string;
  city: string;
  state: string;
  isPrimary: boolean;
}

export interface InventoryLevel {
  id: string;
  variantId: string;
  warehouseId: string;
  onHand: number;
  reserved: number;
  reorderPoint: number;
  updatedAt: string;
}

export interface InventoryMovement {
  id: string;
  variantId: string;
  warehouseId: string;
  type: InventoryMovementType;
  quantityDelta: number;
  reason: string;
  referenceId?: string;
  actorId?: string;
  actorName?: string;
  createdAt: string;
}

// ---------------------------------------------------------------------------
// Customer & Commerce
// ---------------------------------------------------------------------------

export interface Address {
  id: string;
  userId: string;
  label?: string;
  fullName: string;
  line1: string;
  line2?: string;
  city: string;
  state: string; // 2-letter US state code
  postalCode: string;
  country: "US";
  phone: string;
  isDefault: boolean;
}

export type ShippingAddressSnapshot = Omit<Address, "id" | "userId" | "isDefault"> & {
  id?: string;
};

export interface CartItem {
  id: string;
  productId: string;
  productSlug?: string;
  variantId: string;
  sku: string;
  productName: string;
  variantTitle: string;
  imageUrl: string;
  unitPriceCents: number;
  quantity: number;
}

export interface ShippingMethod {
  id: string;
  name: string;
  carrier: CarrierCode;
  estimatedDays: string;
  priceCents: number;
  description?: string;
  isActive?: boolean;
}

export interface OrderItem {
  id: string;
  orderId: string;
  productId: string;
  variantId: string;
  sku: string;
  productName: string;
  variantTitle: string;
  imageUrl: string;
  unitPriceCents: number;
  quantity: number;
  totalCents: number;
  fulfilledQuantity: number;
}

export interface OrderStatusHistoryEntry {
  id: string;
  status: OrderStatus;
  fromStatus?: OrderStatus;
  toStatus?: OrderStatus;
  reason?: string;
  note: string;
  actorName: string;
  createdAt: string;
}

export interface OrderInternalNote {
  id: string;
  actorName: string;
  body: string;
  createdAt: string;
}

export interface Order {
  id: string;
  orderNumber: string; // e.g., "SM-100245"
  customerId: string;
  customerEmail: string;
  customerName: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  fulfillmentStatus: FulfillmentStatus;
  shippingAddressSnapshot: ShippingAddressSnapshot;
  shippingMethodId: string;
  shippingMethodName: string;
  items: OrderItem[];
  statusHistory: OrderStatusHistoryEntry[];
  subtotalCents: number;
  shippingCents: number;
  taxCents: number;
  discountCents: number;
  totalCents: number;
  notes?: string;
  internalNotes?: OrderInternalNote[];
  cancelledAt?: string;
  cancellationReason?: string;
  createdAt: string;
  updatedAt: string;
}

export interface TrackingEvent {
  id: string;
  status: ShipmentStatus;
  location: string;
  description: string;
  occurredAt: string;
}

export interface ShipmentItem {
  orderItemId: string;
  variantId: string;
  sku: string;
  productName: string;
  quantity: number;
}

export interface Shipment {
  id: string;
  orderId: string;
  orderNumber: string;
  warehouseId: string;
  carrier: CarrierCode;
  trackingNumber: string;
  status: ShipmentStatus;
  items: ShipmentItem[];
  events: TrackingEvent[];
  shippedAt?: string;
  estimatedDeliveryAt?: string;
  deliveredAt?: string;
  createdAt: string;
}

export interface ReturnItem {
  orderItemId: string;
  variantId: string;
  sku: string;
  productName: string;
  quantity: number;
  unitPriceCents: number;
  reasonDetail?: string;
}

export interface ReturnTimelineEvent {
  id: string;
  status: ReturnStatus;
  note: string;
  actorName: string;
  createdAt: string;
}

export interface ReturnShippingLabel {
  carrier: CarrierCode;
  trackingNumber: string;
  destinationWarehouse: string;
  issuedAt: string;
}

export interface ReturnRequest {
  id: string;
  rmaNumber: string; // e.g., "RMA-10012"
  orderId: string;
  orderNumber: string;
  customerId: string;
  customerName: string;
  customerEmail?: string;
  reason: string;
  preferredResolution?: "refund" | "exchange";
  customerNotes?: string;
  status: ReturnStatus;
  items: ReturnItem[];
  refundAmountCents: number;
  inspectionCondition?:
    | "unopened"
    | "like_new"
    | "used"
    | "damaged"
    | "defective"
    | "resellable"
    | "not_eligible";
  inspectedWarehouseId?: string;
  inspectedAt?: string;
  inspectedBy?: string;
  refundStatus?: RefundStatus;
  resolutionNote?: string;
  returnLabel?: ReturnShippingLabel;
  timeline?: ReturnTimelineEvent[];
  createdAt: string;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// Community, Support, CMS, AI & System
// ---------------------------------------------------------------------------

export interface Review {
  id: string;
  productId: string;
  customerId: string;
  authorName: string;
  rating: number;
  title: string;
  body: string;
  verifiedPurchase: boolean;
  status: ReviewStatus;
  helpfulCount: number;
  createdAt: string;
}

export interface ProductQuestionAnswer {
  id: string;
  authorName: string;
  authorRole: "customer" | "staff";
  body: string;
  createdAt: string;
}

export interface ProductQuestion {
  id: string;
  productId: string;
  customerId: string;
  authorName: string;
  question: string;
  answers: ProductQuestionAnswer[];
  createdAt: string;
}

export interface TicketMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderRole: "customer" | "staff" | "ai_assistant";
  body: string;
  isInternal?: boolean;
  createdAt: string;
}

export interface SupportTicket {
  id: string;
  ticketNumber: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  subject: string;
  category: "order" | "shipping" | "return" | "product" | "billing" | "account";
  priority: "low" | "medium" | "high" | "urgent";
  status: TicketStatus;
  assignedStaffId?: string;
  assignedStaffName?: string;
  orderNumber?: string;
  rmaNumber?: string;
  aiHandoff: boolean;
  messages: TicketMessage[];
  createdAt: string;
  updatedAt: string;
}

export interface CmsPage {
  id: string;
  slug: string;
  title: string;
  summary: string;
  body: string;
  isPublished: boolean;
  updatedAt: string;
}

export interface Banner {
  id: string;
  title: string;
  subtitle: string;
  ctaLabel: string;
  ctaHref: string;
  imageUrl: string;
  placement: "hero" | "promo_strip" | "category_feature";
  isActive: boolean;
  sortOrder: number;
}

export interface FaqItem {
  id: string;
  category: string;
  question: string;
  answer: string;
  sortOrder: number;
  isPublished: boolean;
}

export interface AiUsageRecord {
  id: string;
  surface: AiSurface;
  feature: string;
  userId?: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCostCents: number;
  latencyMs: number;
  status: "success" | "error" | "rate_limited";
  createdAt: string;
}

export interface AuditLog {
  id: string;
  actorId: string;
  actorName: string;
  actorRole: StaffRole | "system";
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  metadata?: Record<string, string | number | boolean>;
  createdAt: string;
}

// ---------------------------------------------------------------------------
// API Query & Response Helper Types
// ---------------------------------------------------------------------------

export interface ProductQueryFilters {
  categorySlug?: string;
  categoryId?: string;
  brandId?: string;
  brandIds?: string[];
  brandSlug?: string;
  q?: string;
  query?: string;
  minPriceCents?: number;
  maxPriceCents?: number;
  minRating?: number;
  inStockOnly?: boolean;
  featuredOnly?: boolean;
  bestSellerOnly?: boolean;
  newArrivalOnly?: boolean;
  status?: ProductStatus;
  sort?:
    | "featured"
    | "best_selling"
    | "newest"
    | "price_asc"
    | "price_desc"
    | "rating";
}

export interface AdminDashboardKpis {
  grossRevenueCents: number;
  totalOrders: number;
  activeOrders: number;
  averageOrderValueCents: number;
  lowStockSkuCount: number;
  openReturnsCount: number;
  openTicketsCount: number;
  pendingReviewsCount: number;
}
