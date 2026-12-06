from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import Field, field_validator

from app.schemas.auth import CamelModel, CustomerUserResponse
from app.schemas.storefront import (
    OrderItemOut,
    OrderOut,
    OrderStatusHistoryOut,
    ProductQuestionOut,
    ReviewOut,
    ShipmentOut,
    ShippingAddressIn,
)


# ---------------------------------------------------------------------------
# Addresses
# ---------------------------------------------------------------------------


class AddressOut(CamelModel):
    id: str
    user_id: str = Field(..., alias="userId")
    label: str | None = None
    full_name: str = Field(..., alias="fullName")
    line1: str
    line2: str | None = None
    city: str
    state: str
    postal_code: str = Field(..., alias="postalCode")
    country: str
    phone: str
    is_default: bool = Field(..., alias="isDefault")
    created_at: datetime = Field(..., alias="createdAt")


class AddressCreateIn(ShippingAddressIn):
    label: str | None = Field(default=None, max_length=80)
    is_default: bool = Field(default=False, alias="isDefault")


class AddressUpdateIn(CamelModel):
    label: str | None = Field(default=None, max_length=80)
    full_name: str | None = Field(default=None, alias="fullName", min_length=2, max_length=200)
    line1: str | None = Field(default=None, min_length=2, max_length=255)
    line2: str | None = Field(default=None, max_length=255)
    city: str | None = Field(default=None, min_length=2, max_length=120)
    state: str | None = Field(default=None, min_length=2, max_length=2)
    postal_code: str | None = Field(default=None, alias="postalCode", min_length=5, max_length=10)
    phone: str | None = Field(default=None, min_length=7, max_length=40)
    is_default: bool | None = Field(default=None, alias="isDefault")

    @field_validator("state")
    @classmethod
    def normalize_state(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return ShippingAddressIn.validate_us_state(value)

    @field_validator("postal_code")
    @classmethod
    def normalize_zip(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return ShippingAddressIn.validate_us_zip(value)


# ---------------------------------------------------------------------------
# Customer Orders (strictly omits internalNotes)
# ---------------------------------------------------------------------------


class CustomerOrderSummaryOut(CamelModel):
    id: str
    order_number: str = Field(..., alias="orderNumber")
    status: str
    payment_status: str = Field(..., alias="paymentStatus")
    fulfillment_status: str = Field(..., alias="fulfillmentStatus")
    shipping_method_name: str = Field(..., alias="shippingMethodName")
    subtotal_cents: int = Field(..., alias="subtotalCents")
    shipping_cents: int = Field(..., alias="shippingCents")
    tax_cents: int = Field(..., alias="taxCents")
    discount_cents: int = Field(..., alias="discountCents")
    total_cents: int = Field(..., alias="totalCents")
    item_count: int = Field(..., alias="itemCount")
    created_at: datetime = Field(..., alias="createdAt")
    updated_at: datetime = Field(..., alias="updatedAt")


class CustomerOrderDetailOut(OrderOut):
    pass


class CancelOrderIn(CamelModel):
    reason: str = Field(
        default="Cancelled by customer before fulfillment",
        min_length=3,
        max_length=500,
    )


# ---------------------------------------------------------------------------
# Returns / RMA
# ---------------------------------------------------------------------------


class ReturnItemIn(CamelModel):
    order_item_id: str = Field(..., alias="orderItemId", min_length=1)
    quantity: int = Field(..., ge=1, le=99)
    reason_detail: str | None = Field(default=None, alias="reasonDetail", max_length=300)


class CreateReturnIn(CamelModel):
    order_number: str = Field(..., alias="orderNumber", min_length=3, max_length=40)
    reason: str = Field(..., min_length=3, max_length=500)
    preferred_resolution: Literal["refund", "exchange"] = Field(
        default="refund", alias="preferredResolution"
    )
    customer_notes: str | None = Field(default=None, alias="customerNotes", max_length=1000)
    items: list[ReturnItemIn] = Field(..., min_length=1)


class ReturnItemOut(CamelModel):
    id: str
    order_item_id: str = Field(..., alias="orderItemId")
    variant_id: str = Field(..., alias="variantId")
    sku: str
    product_name: str = Field(..., alias="productName")
    quantity: int
    unit_price_cents: int = Field(..., alias="unitPriceCents")
    reason_detail: str | None = Field(default=None, alias="reasonDetail")


class ReturnOut(CamelModel):
    id: str
    rma_number: str = Field(..., alias="rmaNumber")
    order_id: str = Field(..., alias="orderId")
    order_number: str = Field(..., alias="orderNumber")
    customer_id: str | None = Field(default=None, alias="customerId")
    customer_name: str = Field(..., alias="customerName")
    reason: str
    preferred_resolution: str | None = Field(default=None, alias="preferredResolution")
    customer_notes: str | None = Field(default=None, alias="customerNotes")
    status: str
    items: list[ReturnItemOut]
    refund_amount_cents: int = Field(..., alias="refundAmountCents")
    inspection_condition: str | None = Field(default=None, alias="inspectionCondition")
    refund_status: str | None = Field(default=None, alias="refundStatus")
    resolution_note: str | None = Field(default=None, alias="resolutionNote")
    return_label: dict[str, Any] | None = Field(default=None, alias="returnLabel")
    timeline: list[dict[str, Any]] = Field(default_factory=list)
    created_at: datetime = Field(..., alias="createdAt")
    updated_at: datetime = Field(..., alias="updatedAt")


# ---------------------------------------------------------------------------
# Support Tickets (public customer messages only)
# ---------------------------------------------------------------------------


class TicketMessageOut(CamelModel):
    id: str
    sender_id: str = Field(..., alias="senderId")
    sender_name: str = Field(..., alias="senderName")
    sender_type: str = Field(..., alias="senderType")
    body: str
    created_at: datetime = Field(..., alias="createdAt")


class CustomerTicketOut(CamelModel):
    id: str
    ticket_number: str = Field(..., alias="ticketNumber")
    customer_name: str = Field(..., alias="customerName")
    customer_email: str = Field(..., alias="customerEmail")
    subject: str
    category: str
    priority: str
    status: str
    order_number: str | None = Field(default=None, alias="orderNumber")
    rma_number: str | None = Field(default=None, alias="rmaNumber")
    ai_handoff: bool = Field(..., alias="aiHandoff")
    messages: list[TicketMessageOut]
    created_at: datetime = Field(..., alias="createdAt")
    updated_at: datetime = Field(..., alias="updatedAt")


class CreateTicketIn(CamelModel):
    subject: str = Field(..., min_length=3, max_length=280)
    category: Literal["order", "shipping", "return", "product", "billing", "account"] = "order"
    priority: Literal["low", "medium", "high", "urgent"] = "medium"
    message: str = Field(..., min_length=2, max_length=4000)
    order_number: str | None = Field(default=None, alias="orderNumber", max_length=40)
    rma_number: str | None = Field(default=None, alias="rmaNumber", max_length=40)


class TicketReplyIn(CamelModel):
    body: str = Field(..., min_length=1, max_length=4000)


# ---------------------------------------------------------------------------
# Reviews, Questions & CCPA Export
# ---------------------------------------------------------------------------


class CreateReviewIn(CamelModel):
    product_id: str = Field(..., alias="productId", min_length=1)
    rating: int = Field(..., ge=1, le=5)
    title: str = Field(..., min_length=2, max_length=240)
    body: str = Field(..., min_length=5, max_length=3000)


class CustomerReviewOut(ReviewOut):
    status: str


class CreateQuestionIn(CamelModel):
    product_id: str = Field(..., alias="productId", min_length=1)
    question: str = Field(..., min_length=5, max_length=1500)


class WishlistAddIn(CamelModel):
    variant_id: str | None = Field(default=None, alias="variantId")


class WishlistItemOut(CamelModel):
    id: str
    product_id: str = Field(..., alias="productId")
    variant_id: str | None = Field(default=None, alias="variantId")
    slug: str
    product_name: str = Field(..., alias="productName")
    short_desc: str = Field(..., alias="shortDesc")
    brand_name: str = Field(..., alias="brandName")
    category_name: str = Field(..., alias="categoryName")
    image_url: str = Field(..., alias="imageUrl")
    price_cents: int = Field(..., alias="priceCents")
    compare_at_cents: int | None = Field(default=None, alias="compareAtCents")
    available_stock: int = Field(..., alias="availableStock")
    rating_avg: float = Field(..., alias="ratingAvg")
    rating_count: int = Field(..., alias="ratingCount")
    created_at: datetime = Field(..., alias="createdAt")


class WishlistRemoveOut(CamelModel):
    ok: bool = True
    removed: bool
    message: str


class NotificationPreferencesOut(CamelModel):
    user_id: str = Field(..., alias="userId")
    order_updates: bool = Field(..., alias="orderUpdates")
    shipment_updates: bool = Field(..., alias="shipmentUpdates")
    return_updates: bool = Field(..., alias="returnUpdates")
    support_replies: bool = Field(..., alias="supportReplies")
    back_in_stock: bool = Field(..., alias="backInStock")
    marketing_emails: bool = Field(..., alias="marketingEmails")
    sms_enabled: bool = Field(..., alias="smsEnabled")
    updated_at: datetime = Field(..., alias="updatedAt")


class NotificationPreferencesUpdateIn(CamelModel):
    order_updates: bool | None = Field(default=None, alias="orderUpdates")
    shipment_updates: bool | None = Field(default=None, alias="shipmentUpdates")
    return_updates: bool | None = Field(default=None, alias="returnUpdates")
    support_replies: bool | None = Field(default=None, alias="supportReplies")
    back_in_stock: bool | None = Field(default=None, alias="backInStock")
    marketing_emails: bool | None = Field(default=None, alias="marketingEmails")
    sms_enabled: bool | None = Field(default=None, alias="smsEnabled")


class CcpaExportOut(CamelModel):
    exported_at: datetime = Field(..., alias="exportedAt")
    profile: CustomerUserResponse
    addresses: list[AddressOut]
    orders: list[OrderOut]
    returns: list[ReturnOut]
    tickets: list[CustomerTicketOut]
    reviews: list[CustomerReviewOut]
    wishlist: list[WishlistItemOut] = Field(default_factory=list)
    notification_preferences: NotificationPreferencesOut | None = Field(
        default=None, alias="notificationPreferences"
    )
