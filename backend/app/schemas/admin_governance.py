from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import EmailStr, Field

from app.schemas.account import AddressOut, CustomerReviewOut, ReturnOut
from app.schemas.auth import CamelModel
from app.schemas.storefront import OrderOut, ProductQuestionOut


# ---------------------------------------------------------------------------
# Customers 360 & Moderation
# ---------------------------------------------------------------------------


class AdminCustomerSummaryOut(CamelModel):
    id: str
    email: str
    full_name: str = Field(..., alias="fullName")
    phone: str | None = None
    status: str
    status_reason: str | None = Field(default=None, alias="statusReason")
    order_count: int = Field(..., alias="orderCount")
    lifetime_value_cents: int = Field(..., alias="lifetimeValueCents")
    ticket_count: int = Field(..., alias="ticketCount")
    created_at: datetime = Field(..., alias="createdAt")
    last_login_at: datetime | None = Field(default=None, alias="lastLoginAt")


class AdminCustomerDetailOut(AdminCustomerSummaryOut):
    addresses: list[AddressOut]
    orders: list[OrderOut]
    returns: list[ReturnOut]
    tickets: list["AdminTicketSummaryOut"]
    reviews: list[CustomerReviewOut]


class CustomerStatusUpdateIn(CamelModel):
    status: Literal["active", "suspended"]
    reason: str | None = Field(default=None, max_length=500)


class AdminReviewOut(CamelModel):
    id: str
    product_id: str = Field(..., alias="productId")
    product_name: str = Field(..., alias="productName")
    customer_id: str | None = Field(default=None, alias="customerId")
    author_name: str = Field(..., alias="authorName")
    rating: int
    title: str
    body: str
    verified_purchase: bool = Field(..., alias="verifiedPurchase")
    status: str
    helpful_count: int = Field(..., alias="helpfulCount")
    created_at: datetime = Field(..., alias="createdAt")


class ReviewModerationIn(CamelModel):
    status: Literal["pending", "approved", "rejected", "flagged", "hidden"]


class QuestionAnswerIn(CamelModel):
    body: str = Field(..., min_length=2, max_length=2000)


class AdminProductQuestionOut(ProductQuestionOut):
    product_name: str = Field(..., alias="productName")


# ---------------------------------------------------------------------------
# Support Inbox
# ---------------------------------------------------------------------------


class AdminTicketMessageOut(CamelModel):
    id: str
    sender_id: str = Field(..., alias="senderId")
    sender_name: str = Field(..., alias="senderName")
    sender_type: str = Field(..., alias="senderType")
    body: str
    is_internal_note: bool = Field(..., alias="isInternalNote")
    created_at: datetime = Field(..., alias="createdAt")


class AdminTicketSummaryOut(CamelModel):
    id: str
    ticket_number: str = Field(..., alias="ticketNumber")
    customer_id: str | None = Field(default=None, alias="customerId")
    customer_name: str = Field(..., alias="customerName")
    customer_email: str = Field(..., alias="customerEmail")
    subject: str
    category: str
    priority: str
    status: str
    assigned_staff_id: str | None = Field(default=None, alias="assignedStaffId")
    assigned_staff_name: str | None = Field(default=None, alias="assignedStaffName")
    order_number: str | None = Field(default=None, alias="orderNumber")
    rma_number: str | None = Field(default=None, alias="rmaNumber")
    ai_handoff: bool = Field(..., alias="aiHandoff")
    message_count: int = Field(..., alias="messageCount")
    created_at: datetime = Field(..., alias="createdAt")
    updated_at: datetime = Field(..., alias="updatedAt")


class AdminTicketDetailOut(AdminTicketSummaryOut):
    messages: list[AdminTicketMessageOut]


class AdminTicketUpdateIn(CamelModel):
    status: Literal[
        "open",
        "pending_customer",
        "pending_internal",
        "escalated",
        "resolved",
        "closed",
    ] | None = None
    assigned_staff_id: str | None = Field(default=None, alias="assignedStaffId")


class AdminTicketMessageIn(CamelModel):
    body: str = Field(..., min_length=1, max_length=4000)
    is_internal_note: bool = Field(default=False, alias="isInternalNote")


# ---------------------------------------------------------------------------
# CMS Pages, Banners & FAQs
# ---------------------------------------------------------------------------


class CmsPageIn(CamelModel):
    slug: str = Field(..., min_length=2, max_length=140)
    title: str = Field(..., min_length=2, max_length=240)
    summary: str = Field(default="", max_length=500)
    body: str = Field(default="")
    is_published: bool = Field(default=True, alias="isPublished")


class CmsPageUpdateIn(CamelModel):
    slug: str | None = Field(default=None, min_length=2, max_length=140)
    title: str | None = Field(default=None, min_length=2, max_length=240)
    summary: str | None = Field(default=None, max_length=500)
    body: str | None = None
    is_published: bool | None = Field(default=None, alias="isPublished")


class BannerIn(CamelModel):
    title: str = Field(..., min_length=2, max_length=240)
    subtitle: str = Field(default="", max_length=500)
    cta_label: str = Field(..., alias="ctaLabel", min_length=1, max_length=120)
    cta_href: str = Field(..., alias="ctaHref", min_length=1, max_length=255)
    image_url: str = Field(..., alias="imageUrl", min_length=1, max_length=500)
    placement: Literal["hero", "promo_strip", "category_feature"] = "promo_strip"
    is_active: bool = Field(default=True, alias="isActive")
    sort_order: int = Field(default=0, alias="sortOrder")


class BannerUpdateIn(CamelModel):
    title: str | None = Field(default=None, min_length=2, max_length=240)
    subtitle: str | None = Field(default=None, max_length=500)
    cta_label: str | None = Field(default=None, alias="ctaLabel", min_length=1, max_length=120)
    cta_href: str | None = Field(default=None, alias="ctaHref", min_length=1, max_length=255)
    image_url: str | None = Field(default=None, alias="imageUrl", min_length=1, max_length=500)
    placement: Literal["hero", "promo_strip", "category_feature"] | None = None
    is_active: bool | None = Field(default=None, alias="isActive")
    sort_order: int | None = Field(default=None, alias="sortOrder")


class FaqIn(CamelModel):
    category: str = Field(..., min_length=2, max_length=120)
    question: str = Field(..., min_length=3, max_length=1000)
    answer: str = Field(..., min_length=3, max_length=4000)
    sort_order: int = Field(default=0, alias="sortOrder")
    is_published: bool = Field(default=True, alias="isPublished")


class FaqUpdateIn(CamelModel):
    category: str | None = Field(default=None, min_length=2, max_length=120)
    question: str | None = Field(default=None, min_length=3, max_length=1000)
    answer: str | None = Field(default=None, min_length=3, max_length=4000)
    sort_order: int | None = Field(default=None, alias="sortOrder")
    is_published: bool | None = Field(default=None, alias="isPublished")


# ---------------------------------------------------------------------------
# Reports
# ---------------------------------------------------------------------------


class SalesTrendPointOut(CamelModel):
    day: str
    revenue_cents: int = Field(..., alias="revenueCents")
    order_count: int = Field(..., alias="orderCount")


class SalesCategoryRowOut(CamelModel):
    category_id: str = Field(..., alias="categoryId")
    name: str
    units: int
    revenue_cents: int = Field(..., alias="revenueCents")


class SalesReportOut(CamelModel):
    range: str
    order_count: int = Field(..., alias="orderCount")
    gross_revenue_cents: int = Field(..., alias="grossRevenueCents")
    refunds_cents: int = Field(..., alias="refundsCents")
    net_revenue_cents: int = Field(..., alias="netRevenueCents")
    aov_cents: int = Field(..., alias="aovCents")
    daily_trend: list[SalesTrendPointOut] = Field(..., alias="dailyTrend")
    category_breakdown: list[SalesCategoryRowOut] = Field(..., alias="categoryBreakdown")


class WarehouseValuationRowOut(CamelModel):
    warehouse_id: str = Field(..., alias="warehouseId")
    code: str
    name: str
    on_hand: int = Field(..., alias="onHand")
    reserved: int


class AtRiskSkuRowOut(CamelModel):
    id: str
    sku: str
    product_name: str = Field(..., alias="productName")
    warehouse_code: str = Field(..., alias="warehouseCode")
    available: int
    reorder_point: int = Field(..., alias="reorderPoint")
    value_at_risk_cents: int = Field(..., alias="valueAtRiskCents")


class InventoryReportOut(CamelModel):
    retail_on_hand_cents: int = Field(..., alias="retailOnHandCents")
    reserved_value_cents: int = Field(..., alias="reservedValueCents")
    low_stock_count: int = Field(..., alias="lowStockCount")
    out_of_stock_count: int = Field(..., alias="outOfStockCount")
    warehouse_breakdown: list[WarehouseValuationRowOut] = Field(
        ..., alias="warehouseBreakdown"
    )
    at_risk_skus: list[AtRiskSkuRowOut] = Field(..., alias="atRiskSkus")


class ReturnReasonRowOut(CamelModel):
    reason: str
    count: int


class ReturnResolutionRowOut(CamelModel):
    label: str
    count: int
    cents: int


class ReturnsReportOut(CamelModel):
    range: str
    total_rmas: int = Field(..., alias="totalRmas")
    return_rate_pct: float = Field(..., alias="returnRatePct")
    refund_total_cents: int = Field(..., alias="refundTotalCents")
    restocked_rate_pct: float = Field(..., alias="restockedRatePct")
    top_reasons: list[ReturnReasonRowOut] = Field(..., alias="topReasons")
    resolution_breakdown: list[ReturnResolutionRowOut] = Field(
        ..., alias="resolutionBreakdown"
    )


class CarrierFulfillmentRowOut(CamelModel):
    carrier: str
    total: int
    delivered: int
    in_transit: int = Field(..., alias="inTransit")
    exceptions: int


class FulfillmentReportOut(CamelModel):
    range: str
    total_shipments: int = Field(..., alias="totalShipments")
    delivered_rate_pct: float = Field(..., alias="deliveredRatePct")
    active_in_transit: int = Field(..., alias="activeInTransit")
    delayed_or_exceptions: int = Field(..., alias="delayedOrExceptions")
    carrier_breakdown: list[CarrierFulfillmentRowOut] = Field(
        ..., alias="carrierBreakdown"
    )


# ---------------------------------------------------------------------------
# Staff, Audit Logs & Store Settings
# ---------------------------------------------------------------------------


class StaffMemberOut(CamelModel):
    id: str
    email: str
    full_name: str = Field(..., alias="fullName")
    phone: str | None = None
    staff_role: str = Field(..., alias="staffRole")
    status: str
    mfa_enabled: bool = Field(..., alias="mfaEnabled")
    permissions: list[str]
    created_at: datetime = Field(..., alias="createdAt")
    last_login_at: datetime | None = Field(default=None, alias="lastLoginAt")


class InviteStaffIn(CamelModel):
    first_name: str = Field(..., alias="firstName", min_length=1, max_length=100)
    last_name: str = Field(..., alias="lastName", min_length=1, max_length=100)
    email: EmailStr
    role: Literal[
        "super_admin",
        "store_manager",
        "catalog",
        "inventory",
        "fulfillment",
        "support",
        "analyst",
    ]


class InviteStaffResponseOut(CamelModel):
    staff: StaffMemberOut
    temporary_password: str = Field(..., alias="temporaryPassword")


class UpdateStaffRoleIn(CamelModel):
    role: Literal[
        "super_admin",
        "store_manager",
        "catalog",
        "inventory",
        "fulfillment",
        "support",
        "analyst",
    ]


class UpdateStaffStatusIn(CamelModel):
    status: Literal["active", "suspended"]


class AuditLogOut(CamelModel):
    id: str
    actor_id: str = Field(..., alias="actorId")
    actor_name: str = Field(..., alias="actorName")
    actor_role: str = Field(..., alias="actorRole")
    action: str
    entity_type: str = Field(..., alias="entityType")
    entity_id: str = Field(..., alias="entityId")
    summary: str
    metadata: dict[str, Any] | None = None
    before_json: dict[str, Any] | None = Field(default=None, alias="beforeJson")
    after_json: dict[str, Any] | None = Field(default=None, alias="afterJson")
    ip_address: str | None = Field(default=None, alias="ipAddress")
    user_agent: str | None = Field(default=None, alias="userAgent")
    created_at: datetime = Field(..., alias="createdAt")


class PaginatedAuditLogsOut(CamelModel):
    items: list[AuditLogOut]
    total: int
    page: int
    page_size: int = Field(..., alias="pageSize")
    total_pages: int = Field(..., alias="totalPages")
    next_cursor: str | None = Field(default=None, alias="nextCursor")


class GeneralSettingsSchema(CamelModel):
    store_name: str = Field(..., alias="storeName", min_length=2, max_length=160)
    support_email: EmailStr = Field(..., alias="supportEmail")
    timezone: str = Field(..., min_length=2, max_length=80)
    currency: Literal["USD"] = "USD"
    announcement_enabled: bool = Field(..., alias="announcementEnabled")
    announcement_text: str = Field(..., alias="announcementText", max_length=300)


class CheckoutSettingsSchema(CamelModel):
    default_simulated_payment_mode: Literal["auto_paid", "manual", "random"] = Field(
        ..., alias="defaultSimulatedPaymentMode"
    )
    guest_checkout_enabled: bool = Field(..., alias="guestCheckoutEnabled")
    return_window_days: int = Field(..., alias="returnWindowDays", ge=1, le=365)
    no_tax: Literal[True] = Field(True, alias="noTax")
    no_promos: Literal[True] = Field(True, alias="noPromos")


class SecuritySettingsSchema(CamelModel):
    min_password_length: int = Field(..., alias="minPasswordLength", ge=12, le=64)
    staff_mfa_required: bool = Field(..., alias="staffMfaRequired")
    customer_session_days: int = Field(..., alias="customerSessionDays", ge=1, le=90)
    staff_session_hours: int = Field(..., alias="staffSessionHours", ge=1, le=24)
    ccpa_export_enabled: bool = Field(..., alias="ccpaExportEnabled")


class StoreSettingsOut(CamelModel):
    general: GeneralSettingsSchema
    checkout: CheckoutSettingsSchema
    security: SecuritySettingsSchema
    shipping_methods: list[dict[str, Any]] = Field(..., alias="shippingMethods")
    updated_at: datetime = Field(..., alias="updatedAt")


class UpdateStoreSettingsIn(CamelModel):
    general: GeneralSettingsSchema | None = None
    checkout: CheckoutSettingsSchema | None = None
    security: SecuritySettingsSchema | None = None


class ShippingMethodIn(CamelModel):
    name: str = Field(..., min_length=2, max_length=160)
    carrier: Literal["USPS", "UPS", "FedEx", "DHL"]
    estimated_days: str = Field(..., alias="estimatedDays", min_length=2, max_length=80)
    price_cents: int = Field(..., alias="priceCents", ge=0)
    description: str | None = Field(default=None, max_length=300)
    is_active: bool = Field(default=True, alias="isActive")


class ShippingMethodUpdateIn(CamelModel):
    name: str | None = Field(default=None, min_length=2, max_length=160)
    carrier: Literal["USPS", "UPS", "FedEx", "DHL"] | None = None
    estimated_days: str | None = Field(
        default=None, alias="estimatedDays", min_length=2, max_length=80
    )
    price_cents: int | None = Field(default=None, alias="priceCents", ge=0)
    description: str | None = Field(default=None, max_length=300)
    is_active: bool | None = Field(default=None, alias="isActive")
