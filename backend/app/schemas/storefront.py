from datetime import datetime
import re
from typing import Any, Literal

from pydantic import EmailStr, Field, field_validator

from app.schemas.auth import CamelModel


# ---------------------------------------------------------------------------
# Catalog, CMS & Shipping Outputs
# ---------------------------------------------------------------------------


class CategoryOut(CamelModel):
    id: str
    parent_id: str | None = Field(default=None, alias="parentId")
    slug: str
    name: str
    description: str
    image_url: str = Field(..., alias="imageUrl")
    sort_order: int = Field(..., alias="sortOrder")
    active_product_count: int = Field(..., alias="activeProductCount")


class BrandOut(CamelModel):
    id: str
    slug: str
    name: str
    description: str | None = None
    logo_url: str | None = Field(default=None, alias="logoUrl")
    website_url: str | None = Field(default=None, alias="websiteUrl")
    active_product_count: int = Field(..., alias="activeProductCount")


class VariantOut(CamelModel):
    id: str
    product_id: str = Field(..., alias="productId")
    sku: str
    title: str
    price_cents: int = Field(..., alias="priceCents")
    compare_at_cents: int | None = Field(default=None, alias="compareAtCents")
    weight_grams: int = Field(..., alias="weightGrams")
    options: dict[str, str]
    is_default: bool = Field(..., alias="isDefault")
    available_stock: int = Field(..., alias="availableStock")


class ReviewOut(CamelModel):
    id: str
    product_id: str = Field(..., alias="productId")
    author_name: str = Field(..., alias="authorName")
    rating: int
    title: str
    body: str
    verified_purchase: bool = Field(..., alias="verifiedPurchase")
    helpful_count: int = Field(..., alias="helpfulCount")
    created_at: datetime = Field(..., alias="createdAt")


class ProductQuestionOut(CamelModel):
    id: str
    product_id: str = Field(..., alias="productId")
    author_name: str = Field(..., alias="authorName")
    question: str
    answers: list[dict[str, Any]]
    created_at: datetime = Field(..., alias="createdAt")


class ProductSummaryOut(CamelModel):
    id: str
    category_id: str = Field(..., alias="categoryId")
    category_slug: str = Field(..., alias="categorySlug")
    category_name: str = Field(..., alias="categoryName")
    brand_id: str = Field(..., alias="brandId")
    brand_slug: str = Field(..., alias="brandSlug")
    brand_name: str = Field(..., alias="brandName")
    slug: str
    name: str
    short_desc: str = Field(..., alias="shortDesc")
    status: str
    rating_avg: float = Field(..., alias="ratingAvg")
    rating_count: int = Field(..., alias="ratingCount")
    tags: list[str]
    images: list[dict[str, Any]]
    is_featured: bool = Field(..., alias="isFeatured")
    is_best_seller: bool = Field(..., alias="isBestSeller")
    is_new_arrival: bool = Field(..., alias="isNewArrival")
    default_variant: VariantOut | None = Field(default=None, alias="defaultVariant")
    min_price_cents: int = Field(..., alias="minPriceCents")
    total_available_stock: int = Field(..., alias="totalAvailableStock")
    created_at: datetime = Field(..., alias="createdAt")
    updated_at: datetime = Field(..., alias="updatedAt")


class ProductDetailOut(ProductSummaryOut):
    description: str
    specs: dict[str, str]
    variants: list[VariantOut]
    reviews: list[ReviewOut]
    questions: list[ProductQuestionOut]


class PaginatedProductsOut(CamelModel):
    items: list[ProductSummaryOut]
    total: int
    page: int
    page_size: int = Field(..., alias="pageSize")
    total_pages: int = Field(..., alias="totalPages")
    next_cursor: str | None = Field(default=None, alias="nextCursor")


class ShippingMethodOut(CamelModel):
    id: str
    name: str
    carrier: str
    estimated_days: str = Field(..., alias="estimatedDays")
    price_cents: int = Field(..., alias="priceCents")
    description: str | None = None
    is_active: bool = Field(..., alias="isActive")


class BannerOut(CamelModel):
    id: str
    title: str
    subtitle: str
    cta_label: str = Field(..., alias="ctaLabel")
    cta_href: str = Field(..., alias="ctaHref")
    image_url: str = Field(..., alias="imageUrl")
    placement: str
    is_active: bool = Field(..., alias="isActive")
    sort_order: int = Field(..., alias="sortOrder")


class CmsPageOut(CamelModel):
    id: str
    slug: str
    title: str
    summary: str
    body: str
    is_published: bool = Field(..., alias="isPublished")
    updated_at: datetime = Field(..., alias="updatedAt")


class FaqOut(CamelModel):
    id: str
    category: str
    question: str
    answer: str
    sort_order: int = Field(..., alias="sortOrder")
    is_published: bool = Field(..., alias="isPublished")


# ---------------------------------------------------------------------------
# Persistent Cart Schemas
# ---------------------------------------------------------------------------


class CartItemOut(CamelModel):
    id: str
    product_id: str = Field(..., alias="productId")
    product_slug: str = Field(..., alias="productSlug")
    variant_id: str = Field(..., alias="variantId")
    sku: str
    product_name: str = Field(..., alias="productName")
    variant_title: str = Field(..., alias="variantTitle")
    image_url: str = Field(..., alias="imageUrl")
    unit_price_cents: int = Field(..., alias="unitPriceCents")
    quantity: int
    line_total_cents: int = Field(..., alias="lineTotalCents")
    available_stock: int = Field(..., alias="availableStock")


class CartOut(CamelModel):
    id: str | None = None
    items: list[CartItemOut]
    item_count: int = Field(..., alias="itemCount")
    subtotal_cents: int = Field(..., alias="subtotalCents")


class AddCartItemIn(CamelModel):
    variant_id: str = Field(..., alias="variantId", min_length=1)
    quantity: int = Field(1, ge=1, le=99)


class UpdateCartItemIn(CamelModel):
    quantity: int = Field(..., ge=0, le=99)


class MergeCartItemIn(CamelModel):
    variant_id: str = Field(..., alias="variantId", min_length=1)
    quantity: int = Field(..., ge=1, le=99)


class MergeCartIn(CamelModel):
    items: list[MergeCartItemIn] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Checkout & Public Order Tracking Schemas
# ---------------------------------------------------------------------------

US_STATE_RE = re.compile(r"^[A-Z]{2}$")
US_ZIP_RE = re.compile(r"^\d{5}(?:-\d{4})?$")


class ShippingAddressIn(CamelModel):
    full_name: str = Field(..., alias="fullName", min_length=2, max_length=200)
    line1: str = Field(..., min_length=2, max_length=255)
    line2: str | None = Field(default=None, max_length=255)
    city: str = Field(..., min_length=2, max_length=120)
    state: str = Field(..., min_length=2, max_length=2)
    postal_code: str = Field(..., alias="postalCode", min_length=5, max_length=10)
    country: Literal["US"] = "US"
    phone: str = Field(..., min_length=7, max_length=40)

    @field_validator("state")
    @classmethod
    def validate_us_state(cls, value: str) -> str:
        normalized = value.strip().upper()
        if not US_STATE_RE.match(normalized):
            raise ValueError("State must be a valid 2-letter US state code.")
        return normalized

    @field_validator("postal_code")
    @classmethod
    def validate_us_zip(cls, value: str) -> str:
        normalized = value.strip()
        if not US_ZIP_RE.match(normalized):
            raise ValueError("Postal code must be 5 digits or ZIP+4 (e.g., 10013 or 10013-1234).")
        return normalized


class CheckoutIn(CamelModel):
    idempotency_key: str | None = Field(default=None, alias="idempotencyKey", max_length=128)
    email: EmailStr
    shipping_address: ShippingAddressIn = Field(..., alias="shippingAddress")
    shipping_method_id: str = Field(..., alias="shippingMethodId", min_length=1)
    notes: str | None = Field(default=None, max_length=1000)
    payment_mode_override: Literal["auto_paid", "manual", "random"] | None = Field(
        default=None, alias="paymentModeOverride"
    )


class OrderItemOut(CamelModel):
    id: str
    order_id: str = Field(..., alias="orderId")
    product_id: str = Field(..., alias="productId")
    variant_id: str = Field(..., alias="variantId")
    sku: str
    product_name: str = Field(..., alias="productName")
    variant_title: str = Field(..., alias="variantTitle")
    image_url: str = Field(..., alias="imageUrl")
    unit_price_cents: int = Field(..., alias="unitPriceCents")
    quantity: int
    total_cents: int = Field(..., alias="totalCents")
    fulfilled_quantity: int = Field(..., alias="fulfilledQuantity")


class OrderStatusHistoryOut(CamelModel):
    id: str
    status: str
    from_status: str | None = Field(default=None, alias="fromStatus")
    to_status: str | None = Field(default=None, alias="toStatus")
    reason: str | None = None
    note: str
    actor_name: str = Field(..., alias="actorName")
    created_at: datetime = Field(..., alias="createdAt")


class TrackingEventOut(CamelModel):
    id: str
    status: str
    location: str
    description: str
    occurred_at: datetime = Field(..., alias="occurredAt")


class ShipmentOut(CamelModel):
    id: str
    order_id: str = Field(..., alias="orderId")
    order_number: str = Field(..., alias="orderNumber")
    warehouse_id: str = Field(..., alias="warehouseId")
    carrier: str
    tracking_number: str = Field(..., alias="trackingNumber")
    status: str
    items: list[dict[str, Any]]
    events: list[TrackingEventOut]
    shipped_at: datetime | None = Field(default=None, alias="shippedAt")
    estimated_delivery_at: datetime | None = Field(
        default=None, alias="estimatedDeliveryAt"
    )
    delivered_at: datetime | None = Field(default=None, alias="deliveredAt")
    created_at: datetime = Field(..., alias="createdAt")


class OrderOut(CamelModel):
    id: str
    order_number: str = Field(..., alias="orderNumber")
    customer_id: str | None = Field(default=None, alias="customerId")
    customer_email: str = Field(..., alias="customerEmail")
    customer_name: str = Field(..., alias="customerName")
    status: str
    payment_status: str = Field(..., alias="paymentStatus")
    fulfillment_status: str = Field(..., alias="fulfillmentStatus")
    shipping_address_snapshot: dict[str, Any] = Field(
        ..., alias="shippingAddressSnapshot"
    )
    shipping_method_id: str = Field(..., alias="shippingMethodId")
    shipping_method_name: str = Field(..., alias="shippingMethodName")
    subtotal_cents: int = Field(..., alias="subtotalCents")
    shipping_cents: int = Field(..., alias="shippingCents")
    tax_cents: int = Field(..., alias="taxCents")
    discount_cents: int = Field(..., alias="discountCents")
    total_cents: int = Field(..., alias="totalCents")
    notes: str | None = None
    cancelled_at: datetime | None = Field(default=None, alias="cancelledAt")
    cancellation_reason: str | None = Field(default=None, alias="cancellationReason")
    created_at: datetime = Field(..., alias="createdAt")
    updated_at: datetime = Field(..., alias="updatedAt")
    items: list[OrderItemOut]
    status_history: list[OrderStatusHistoryOut] = Field(..., alias="statusHistory")
    shipments: list[ShipmentOut]


class TrackOrderIn(CamelModel):
    order_number: str = Field(..., alias="orderNumber", min_length=3, max_length=40)
    email: EmailStr


class OrderTrackingOut(CamelModel):
    """Public tracking payload: strictly excludes internalNotes and private account metadata."""

    id: str
    order_number: str = Field(..., alias="orderNumber")
    customer_name: str = Field(..., alias="customerName")
    status: str
    payment_status: str = Field(..., alias="paymentStatus")
    fulfillment_status: str = Field(..., alias="fulfillmentStatus")
    shipping_method_name: str = Field(..., alias="shippingMethodName")
    shipping_address_snapshot: dict[str, Any] = Field(
        ..., alias="shippingAddressSnapshot"
    )
    subtotal_cents: int = Field(..., alias="subtotalCents")
    shipping_cents: int = Field(..., alias="shippingCents")
    tax_cents: int = Field(..., alias="taxCents")
    discount_cents: int = Field(..., alias="discountCents")
    total_cents: int = Field(..., alias="totalCents")
    created_at: datetime = Field(..., alias="createdAt")
    updated_at: datetime = Field(..., alias="updatedAt")
    items: list[OrderItemOut]
    status_history: list[OrderStatusHistoryOut] = Field(..., alias="statusHistory")
    shipments: list[ShipmentOut]
