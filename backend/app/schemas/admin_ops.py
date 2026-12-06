from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import Field

from app.schemas.account import ReturnItemOut
from app.schemas.auth import CamelModel
from app.schemas.storefront import (
    OrderItemOut,
    OrderStatusHistoryOut,
    ShipmentOut,
)


# ---------------------------------------------------------------------------
# Admin Catalog & Taxonomy
# ---------------------------------------------------------------------------


class VariantCreateIn(CamelModel):
    sku: str = Field(..., min_length=2, max_length=80)
    title: str = Field(..., min_length=1, max_length=200)
    price_cents: int = Field(..., alias="priceCents", ge=0)
    compare_at_cents: int | None = Field(default=None, alias="compareAtCents", ge=0)
    weight_grams: int = Field(default=0, alias="weightGrams", ge=0)
    options: dict[str, str] = Field(default_factory=dict)
    is_default: bool = Field(default=False, alias="isDefault")


class VariantUpdateIn(CamelModel):
    id: str | None = None
    sku: str = Field(..., min_length=2, max_length=80)
    title: str = Field(..., min_length=1, max_length=200)
    price_cents: int = Field(..., alias="priceCents", ge=0)
    compare_at_cents: int | None = Field(default=None, alias="compareAtCents", ge=0)
    weight_grams: int = Field(default=0, alias="weightGrams", ge=0)
    options: dict[str, str] = Field(default_factory=dict)
    is_default: bool = Field(default=False, alias="isDefault")


class AdminProductCreateIn(CamelModel):
    category_id: str = Field(..., alias="categoryId", min_length=1)
    brand_id: str = Field(..., alias="brandId", min_length=1)
    slug: str = Field(..., min_length=2, max_length=180)
    name: str = Field(..., min_length=2, max_length=240)
    short_desc: str = Field(default="", alias="shortDesc", max_length=500)
    description: str = Field(default="")
    specs: dict[str, str] = Field(default_factory=dict)
    status: Literal["draft", "active", "archived"] = "draft"
    tags: list[str] = Field(default_factory=list)
    images: list[dict[str, Any]] = Field(default_factory=list)
    is_featured: bool = Field(default=False, alias="isFeatured")
    is_best_seller: bool = Field(default=False, alias="isBestSeller")
    is_new_arrival: bool = Field(default=False, alias="isNewArrival")
    variants: list[VariantCreateIn] = Field(..., min_length=1)


class AdminProductUpdateIn(CamelModel):
    category_id: str | None = Field(default=None, alias="categoryId")
    brand_id: str | None = Field(default=None, alias="brandId")
    slug: str | None = Field(default=None, min_length=2, max_length=180)
    name: str | None = Field(default=None, min_length=2, max_length=240)
    short_desc: str | None = Field(default=None, alias="shortDesc", max_length=500)
    description: str | None = None
    specs: dict[str, str] | None = None
    status: Literal["draft", "active", "archived"] | None = None
    tags: list[str] | None = None
    images: list[dict[str, Any]] | None = None
    is_featured: bool | None = Field(default=None, alias="isFeatured")
    is_best_seller: bool | None = Field(default=None, alias="isBestSeller")
    is_new_arrival: bool | None = Field(default=None, alias="isNewArrival")
    variants: list[VariantUpdateIn] | None = None


class AdminProductStatusIn(CamelModel):
    status: Literal["draft", "active", "archived"]


class AdminBulkImportIn(CamelModel):
    products: list[AdminProductCreateIn] = Field(..., min_length=1, max_length=100)


class AdminVariantOut(CamelModel):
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


class AdminProductOut(CamelModel):
    id: str
    category_id: str = Field(..., alias="categoryId")
    brand_id: str = Field(..., alias="brandId")
    slug: str
    name: str
    short_desc: str = Field(..., alias="shortDesc")
    description: str
    specs: dict[str, str]
    status: str
    rating_avg: float = Field(..., alias="ratingAvg")
    rating_count: int = Field(..., alias="ratingCount")
    tags: list[str]
    images: list[dict[str, Any]]
    is_featured: bool = Field(..., alias="isFeatured")
    is_best_seller: bool = Field(..., alias="isBestSeller")
    is_new_arrival: bool = Field(..., alias="isNewArrival")
    variants: list[AdminVariantOut]
    created_at: datetime = Field(..., alias="createdAt")
    updated_at: datetime = Field(..., alias="updatedAt")


class CategoryCreateIn(CamelModel):
    parent_id: str | None = Field(default=None, alias="parentId")
    slug: str = Field(..., min_length=2, max_length=140)
    name: str = Field(..., min_length=2, max_length=160)
    description: str = ""
    image_url: str = Field(default="", alias="imageUrl")
    sort_order: int = Field(default=0, alias="sortOrder")


class CategoryUpdateIn(CamelModel):
    parent_id: str | None = Field(default=None, alias="parentId")
    slug: str | None = Field(default=None, min_length=2, max_length=140)
    name: str | None = Field(default=None, min_length=2, max_length=160)
    description: str | None = None
    image_url: str | None = Field(default=None, alias="imageUrl")
    sort_order: int | None = Field(default=None, alias="sortOrder")


class BrandCreateIn(CamelModel):
    slug: str = Field(..., min_length=2, max_length=140)
    name: str = Field(..., min_length=2, max_length=160)
    description: str | None = None
    logo_url: str | None = Field(default=None, alias="logoUrl")
    website_url: str | None = Field(default=None, alias="websiteUrl")


class BrandUpdateIn(CamelModel):
    slug: str | None = Field(default=None, min_length=2, max_length=140)
    name: str | None = Field(default=None, min_length=2, max_length=160)
    description: str | None = None
    logo_url: str | None = Field(default=None, alias="logoUrl")
    website_url: str | None = Field(default=None, alias="websiteUrl")


# ---------------------------------------------------------------------------
# Admin Warehouses & Inventory
# ---------------------------------------------------------------------------


class WarehouseOut(CamelModel):
    id: str
    code: str
    name: str
    city: str
    state: str
    is_primary: bool = Field(..., alias="isPrimary")


class WarehouseCreateIn(CamelModel):
    code: str = Field(..., min_length=2, max_length=24)
    name: str = Field(..., min_length=2, max_length=160)
    city: str = Field(..., min_length=2, max_length=120)
    state: str = Field(..., min_length=2, max_length=2)
    is_primary: bool = Field(default=False, alias="isPrimary")


class WarehouseUpdateIn(CamelModel):
    code: str | None = Field(default=None, min_length=2, max_length=24)
    name: str | None = Field(default=None, min_length=2, max_length=160)
    city: str | None = Field(default=None, min_length=2, max_length=120)
    state: str | None = Field(default=None, min_length=2, max_length=2)
    is_primary: bool | None = Field(default=None, alias="isPrimary")


class InventoryLevelOut(CamelModel):
    id: str
    variant_id: str = Field(..., alias="variantId")
    warehouse_id: str = Field(..., alias="warehouseId")
    warehouse_code: str = Field(..., alias="warehouseCode")
    sku: str
    product_name: str = Field(..., alias="productName")
    variant_title: str = Field(..., alias="variantTitle")
    on_hand: int = Field(..., alias="onHand")
    reserved: int
    available: int
    reorder_point: int = Field(..., alias="reorderPoint")
    health: str
    updated_at: datetime = Field(..., alias="updatedAt")


class InventoryMovementOut(CamelModel):
    id: str
    variant_id: str = Field(..., alias="variantId")
    warehouse_id: str = Field(..., alias="warehouseId")
    type: str
    quantity_delta: int = Field(..., alias="quantityDelta")
    reason: str
    reference_id: str | None = Field(default=None, alias="referenceId")
    actor_id: str | None = Field(default=None, alias="actorId")
    actor_name: str | None = Field(default=None, alias="actorName")
    created_at: datetime = Field(..., alias="createdAt")


class InventoryAdjustIn(CamelModel):
    variant_id: str = Field(..., alias="variantId", min_length=1)
    warehouse_id: str = Field(..., alias="warehouseId", min_length=1)
    quantity_delta: int = Field(..., alias="quantityDelta")
    movement_type: Literal["restock", "adjust"] = Field(
        default="adjust", alias="movementType"
    )
    reason: str = Field(..., min_length=2, max_length=300)


class InventoryTransferIn(CamelModel):
    variant_id: str = Field(..., alias="variantId", min_length=1)
    from_warehouse_id: str = Field(..., alias="fromWarehouseId", min_length=1)
    to_warehouse_id: str = Field(..., alias="toWarehouseId", min_length=1)
    quantity: int = Field(..., ge=1)
    reason: str = Field(default="Inter-warehouse stock transfer", min_length=2, max_length=300)


class InventoryReorderPointIn(CamelModel):
    variant_id: str = Field(..., alias="variantId", min_length=1)
    warehouse_id: str = Field(..., alias="warehouseId", min_length=1)
    reorder_point: int = Field(..., alias="reorderPoint", ge=0)


# ---------------------------------------------------------------------------
# Admin Orders, Shipments & Returns / RMA
# ---------------------------------------------------------------------------


class AdminOrderOut(CamelModel):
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
    internal_notes: list[dict[str, Any]] = Field(
        default_factory=list, alias="internalNotes"
    )
    cancelled_at: datetime | None = Field(default=None, alias="cancelledAt")
    cancellation_reason: str | None = Field(default=None, alias="cancellationReason")
    created_at: datetime = Field(..., alias="createdAt")
    updated_at: datetime = Field(..., alias="updatedAt")
    items: list[OrderItemOut]
    status_history: list[OrderStatusHistoryOut] = Field(..., alias="statusHistory")
    shipments: list[ShipmentOut]


class OrderTransitionIn(CamelModel):
    status: Literal[
        "pending",
        "confirmed",
        "processing",
        "partially_shipped",
        "shipped",
        "delivered",
        "completed",
        "cancelled",
        "on_hold",
    ]
    reason: str | None = Field(default=None, max_length=500)
    note: str = Field(default="", max_length=500)


class OrderPaymentStatusIn(CamelModel):
    payment_status: Literal[
        "unpaid",
        "pending",
        "authorized",
        "paid",
        "failed",
        "partially_refunded",
        "refunded",
        "voided",
    ] = Field(..., alias="paymentStatus")
    note: str = Field(default="", max_length=300)


class OrderInternalNoteIn(CamelModel):
    body: str = Field(..., min_length=1, max_length=1000)


class ShipmentItemIn(CamelModel):
    variant_id: str = Field(..., alias="variantId", min_length=1)
    quantity: int = Field(..., ge=1)


class CreateShipmentIn(CamelModel):
    warehouse_id: str = Field(..., alias="warehouseId", min_length=1)
    carrier: Literal["USPS", "UPS", "FedEx", "DHL"]
    tracking_number: str | None = Field(default=None, alias="trackingNumber", max_length=120)
    items: list[ShipmentItemIn] = Field(..., min_length=1)


class AddTrackingEventIn(CamelModel):
    status: Literal[
        "label_created",
        "picked_up",
        "in_transit",
        "out_for_delivery",
        "delivered",
        "delayed",
        "exception",
        "returned_to_sender",
    ]
    location: str = Field(..., min_length=2, max_length=160)
    description: str = Field(..., min_length=2, max_length=500)


class AdminReturnOut(CamelModel):
    id: str
    rma_number: str = Field(..., alias="rmaNumber")
    order_id: str = Field(..., alias="orderId")
    order_number: str = Field(..., alias="orderNumber")
    customer_id: str | None = Field(default=None, alias="customerId")
    customer_name: str = Field(..., alias="customerName")
    customer_email: str | None = Field(default=None, alias="customerEmail")
    reason: str
    preferred_resolution: str | None = Field(default=None, alias="preferredResolution")
    customer_notes: str | None = Field(default=None, alias="customerNotes")
    status: str
    items: list[ReturnItemOut]
    refund_amount_cents: int = Field(..., alias="refundAmountCents")
    inspection_condition: str | None = Field(default=None, alias="inspectionCondition")
    inspected_warehouse_id: str | None = Field(
        default=None, alias="inspectedWarehouseId"
    )
    inspected_at: datetime | None = Field(default=None, alias="inspectedAt")
    inspected_by: str | None = Field(default=None, alias="inspectedBy")
    refund_status: str | None = Field(default=None, alias="refundStatus")
    resolution_note: str | None = Field(default=None, alias="resolutionNote")
    return_label: dict[str, Any] | None = Field(default=None, alias="returnLabel")
    activity_log: list[dict[str, Any]] = Field(
        default_factory=list, alias="activityLog"
    )
    created_at: datetime = Field(..., alias="createdAt")
    updated_at: datetime = Field(..., alias="updatedAt")


class ReturnTransitionIn(CamelModel):
    status: Literal[
        "requested",
        "approved",
        "rejected",
        "label_issued",
        "in_transit",
        "received",
        "inspected",
        "refund_pending",
        "refunded",
        "exchanged",
        "closed",
    ]
    note: str = Field(default="", max_length=500)
    carrier: Literal["USPS", "UPS", "FedEx", "DHL"] = "UPS"


class ReturnInspectIn(CamelModel):
    condition: Literal["resellable", "damaged", "not_eligible"]
    outcome: Literal["refund_pending", "exchanged", "rejected"]
    notes: str = Field(..., min_length=2, max_length=500)
    restock_warehouse_id: str | None = Field(default=None, alias="restockWarehouseId")


class ReturnRefundIn(CamelModel):
    refund_status: Literal["processed", "failed", "cancelled"] = Field(
        ..., alias="refundStatus"
    )
    refund_amount_cents: int | None = Field(
        default=None, alias="refundAmountCents", ge=0
    )
    note: str = Field(default="", max_length=500)
