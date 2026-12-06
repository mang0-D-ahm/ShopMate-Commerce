from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import pyotp
from argon2 import PasswordHasher
from sqlalchemy.orm import Session

from app.core.database import SessionLocal
from app.core.security import MFA_ENC_PREFIX, encrypt_mfa_secret
from app.models import (
    Address,
    AiPrompt,
    AiUsageLog,
    AuditLog,
    Banner,
    Brand,
    Category,
    CmsPage,
    Faq,
    InventoryLevel,
    InventoryMovement,
    Order,
    OrderItem,
    OrderStatusHistory,
    Product,
    ProductQuestion,
    ProductVariant,
    ReturnItem,
    ReturnRequest,
    Review,
    Shipment,
    ShippingMethod,
    StoreSettings,
    SupportTicket,
    TicketMessage,
    TrackingEvent,
    User,
    Warehouse,
)

SEED_DATA_PATH = Path(__file__).resolve().parent / "seed_data.json"
ph = PasswordHasher()

DEFAULT_PROMPTS: list[dict[str, Any]] = [
    {
        "id": "storefront_assistant",
        "name": "Storefront Shopping Assistant",
        "description": (
            "Primary tool-grounded concierge guiding catalog discovery, "
            "real-time inventory checks, and CMS policy citations."
        ),
        "version": "v1.2",
        "system_prompt": (
            "You are ShopMate AI, the storefront concierge for ShopMate Commerce.\n"
            "Always ground product availability in live search_catalog and check_inventory tool outputs.\n"
            "Never invent prices, promo codes, tax calculations, or unverified SKUs.\n"
            "Cite published shipping, return, and FAQ policies with direct routes (/pages/shipping, /pages/returns, /faq)."
        ),
        "temperature": 0.2,
        "max_tokens": 700,
        "updated_at": "2026-11-24T10:15:00Z",
        "updated_by": "Alex Chen",
        "version_history": [
            {
                "version": "v1.1",
                "systemPrompt": "Use search_catalog and check_inventory before recommending any product.",
                "temperature": 0.25,
                "maxTokens": 650,
                "updatedAt": "2026-11-18T14:20:00Z",
                "updatedBy": "Alex Chen",
                "note": "Added explicit transparent pricing reminder",
            }
        ],
    },
    {
        "id": "order_lookup_guard",
        "name": "Order Lookup & PII Guard",
        "description": (
            "Enforces strict customer ownership checks and guest orderNumber + email "
            "verification before surfacing shipment telemetry."
        ),
        "version": "v1.1",
        "system_prompt": (
            "Strictly protect customer PII during lookup_order tool calls.\n"
            "Signed-in customers only access their own orders; guests must provide matching SM-XXXXXX and checkout email."
        ),
        "temperature": 0.0,
        "max_tokens": 450,
        "updated_at": "2026-11-22T14:30:00Z",
        "updated_by": "Alex Chen",
        "version_history": [
            {
                "version": "v1.0",
                "systemPrompt": "Verify order number and email address before sharing tracking numbers.",
                "temperature": 0.0,
                "maxTokens": 400,
                "updatedAt": "2026-11-11T11:10:00Z",
                "updatedBy": "Alex Chen",
                "note": "Baseline privacy gate",
            }
        ],
    },
    {
        "id": "handoff_summarizer",
        "name": "Human Handoff Summarizer",
        "description": (
            "Packages storefront chat transcripts, detected intent, and referenced order IDs "
            "into structured /admin/tickets escalations."
        ),
        "version": "v1.0",
        "system_prompt": (
            "Summarize the conversation into a concise, actionable support brief when creating a human handoff ticket."
        ),
        "temperature": 0.1,
        "max_tokens": 550,
        "updated_at": "2026-11-18T09:00:00Z",
        "updated_by": "Alex Chen",
        "version_history": [],
    },
]

FEATURE_TO_INTENT = {
    "catalog_gift_advisor": "product_search",
    "spec_comparison_assistant": "product_search",
    "order_status_concierge": "order_status",
    "return_eligibility_helper": "return_help",
    "support_reply_draft": "handoff",
    "inventory_reorder_digest": "policy_faq",
    "product_copy_enhancer": "product_search",
}


def parse_dt(value: str | None) -> datetime | None:
    if not value:
        return None
    normalized = value.replace("Z", "+00:00")
    parsed = datetime.fromisoformat(normalized)
    if parsed.tzinfo is None:
        return parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def seed_database(db: Session) -> dict[str, int]:
    if not SEED_DATA_PATH.exists():
        raise FileNotFoundError(f"Seed snapshot missing at {SEED_DATA_PATH}")

    data: dict[str, Any] = json.loads(SEED_DATA_PATH.read_text(encoding="utf-8"))
    inserted: dict[str, int] = {}

    def bump(key: str) -> None:
        inserted[key] = inserted.get(key, 0) + 1

    # Precompute hashes once per demo role password to keep seed fast
    customer_hash = ph.hash("ShopMateDemo123!")
    staff_hash = ph.hash("AdminShopMate123!")

    # 1. Users (two-realm auth + demo credentials)
    users_by_id: dict[str, dict[str, Any]] = {}
    for raw_user in data.get("users", []):
        uid = raw_user["id"]
        email = (
            "superadmin@example.com" if uid == "staff-01" else raw_user["email"]
        )
        users_by_id[uid] = {**raw_user, "email": email}

        existing_user = db.get(User, uid)
        if existing_user is None:
            is_staff = raw_user["userType"] == "staff"
            mfa_enabled = bool(raw_user.get("mfaEnabled", False))
            db.add(
                User(
                    id=uid,
                    email=email,
                    full_name=raw_user["fullName"],
                    phone=raw_user.get("phone"),
                    avatar_url=raw_user.get("avatarUrl"),
                    user_type=raw_user["userType"],
                    staff_role=raw_user.get("staffRole") if is_staff else None,
                    permissions=raw_user.get("permissions", []),
                    status=raw_user.get("status", "active"),
                    status_reason=raw_user.get("statusReason"),
                    password_hash=staff_hash if is_staff else customer_hash,
                    mfa_enabled=mfa_enabled,
                    mfa_secret=(
                        encrypt_mfa_secret(pyotp.random_base32()) if is_staff else None
                    ),
                    created_at=parse_dt(raw_user.get("createdAt"))
                    or datetime.now(timezone.utc),
                    last_login_at=parse_dt(raw_user.get("lastLoginAt")),
                )
            )
            bump("users")
        elif existing_user.user_type == "staff":
            if not existing_user.mfa_secret:
                existing_user.mfa_secret = encrypt_mfa_secret(pyotp.random_base32())
            elif not existing_user.mfa_secret.startswith(MFA_ENC_PREFIX):
                existing_user.mfa_secret = encrypt_mfa_secret(existing_user.mfa_secret)
    db.flush()

    # 2. Addresses
    for addr in data.get("addresses", []):
        if addr["userId"] not in users_by_id:
            continue
        if db.get(Address, addr["id"]) is None:
            db.add(
                Address(
                    id=addr["id"],
                    user_id=addr["userId"],
                    label=addr.get("label"),
                    full_name=addr["fullName"],
                    line1=addr["line1"],
                    line2=addr.get("line2"),
                    city=addr["city"],
                    state=addr["state"],
                    postal_code=addr["postalCode"],
                    country=addr.get("country", "US"),
                    phone=addr["phone"],
                    is_default=bool(addr.get("isDefault", False)),
                )
            )
            bump("addresses")

    # 3. Categories (roots before subcategories)
    raw_categories = data.get("categories", [])
    ordered_categories = sorted(
        raw_categories, key=lambda c: (0 if c.get("parentId") is None else 1)
    )
    for cat in ordered_categories:
        if db.get(Category, cat["id"]) is None:
            db.add(
                Category(
                    id=cat["id"],
                    parent_id=cat.get("parentId"),
                    slug=cat["slug"],
                    name=cat["name"],
                    description=cat.get("description", ""),
                    image_url=cat.get("imageUrl", ""),
                    sort_order=int(cat.get("sortOrder") or 0),
                )
            )
            bump("categories")
    db.flush()

    # 4. Brands
    for brand in data.get("brands", []):
        if db.get(Brand, brand["id"]) is None:
            db.add(
                Brand(
                    id=brand["id"],
                    slug=brand["slug"],
                    name=brand["name"],
                    description=brand.get("description"),
                    logo_url=brand.get("logoUrl"),
                    website_url=brand.get("websiteUrl"),
                )
            )
            bump("brands")
    db.flush()

    # 5. Products & Variants
    for prod in data.get("products", []):
        if db.get(Product, prod["id"]) is None:
            db.add(
                Product(
                    id=prod["id"],
                    category_id=prod["categoryId"],
                    brand_id=prod["brandId"],
                    slug=prod["slug"],
                    name=prod["name"],
                    short_desc=prod.get("shortDesc", ""),
                    description=prod.get("description", ""),
                    specs=prod.get("specs", {}),
                    status=prod.get("status", "active"),
                    rating_avg=float(prod.get("ratingAvg", 0.0)),
                    rating_count=int(prod.get("ratingCount", 0)),
                    tags=prod.get("tags", []),
                    images=prod.get("images", []),
                    is_featured=bool(prod.get("isFeatured", False)),
                    is_best_seller=bool(prod.get("isBestSeller", False)),
                    is_new_arrival=bool(prod.get("isNewArrival", False)),
                    created_at=parse_dt(prod.get("createdAt"))
                    or datetime.now(timezone.utc),
                    updated_at=parse_dt(prod.get("updatedAt"))
                    or datetime.now(timezone.utc),
                )
            )
            bump("products")

        for var in prod.get("variants", []):
            if db.get(ProductVariant, var["id"]) is None:
                db.add(
                    ProductVariant(
                        id=var["id"],
                        product_id=prod["id"],
                        sku=var["sku"],
                        title=var["title"],
                        price_cents=int(var["priceCents"]),
                        compare_at_cents=var.get("compareAtCents"),
                        weight_grams=int(var.get("weightGrams", 0)),
                        options=var.get("options", {}),
                        is_default=bool(var.get("isDefault", False)),
                    )
                )
                bump("product_variants")
    db.flush()

    # 6. Warehouses, Inventory Levels & Movements
    for wh in data.get("warehouses", []):
        if db.get(Warehouse, wh["id"]) is None:
            db.add(
                Warehouse(
                    id=wh["id"],
                    code=wh["code"],
                    name=wh["name"],
                    city=wh["city"],
                    state=wh["state"],
                    is_primary=bool(wh.get("isPrimary", False)),
                )
            )
            bump("warehouses")
    db.flush()

    for lvl in data.get("inventoryLevels", []):
        if db.get(InventoryLevel, lvl["id"]) is None:
            on_hand = max(0, int(lvl["onHand"]))
            reserved = max(0, min(on_hand, int(lvl["reserved"])))
            db.add(
                InventoryLevel(
                    id=lvl["id"],
                    variant_id=lvl["variantId"],
                    warehouse_id=lvl["warehouseId"],
                    on_hand=on_hand,
                    reserved=reserved,
                    reorder_point=int(lvl.get("reorderPoint", 5)),
                    updated_at=parse_dt(lvl.get("updatedAt"))
                    or datetime.now(timezone.utc),
                )
            )
            bump("inventory_levels")

    for mov in data.get("inventoryMovements", []):
        if db.get(InventoryMovement, mov["id"]) is None:
            db.add(
                InventoryMovement(
                    id=mov["id"],
                    variant_id=mov["variantId"],
                    warehouse_id=mov["warehouseId"],
                    type=mov["type"],
                    quantity_delta=int(mov["quantityDelta"]),
                    reason=mov["reason"],
                    reference_id=mov.get("referenceId"),
                    actor_id=mov.get("actorId"),
                    actor_name=mov.get("actorName"),
                    created_at=parse_dt(mov.get("createdAt"))
                    or datetime.now(timezone.utc),
                )
            )
            bump("inventory_movements")

    # 7. Shipping Methods
    shipping_methods = data.get("shippingMethods", [])
    for method in shipping_methods:
        if db.get(ShippingMethod, method["id"]) is None:
            db.add(
                ShippingMethod(
                    id=method["id"],
                    name=method["name"],
                    carrier=method["carrier"],
                    estimated_days=method["estimatedDays"],
                    price_cents=int(method["priceCents"]),
                    description=method.get("description"),
                    is_active=bool(method.get("isActive", True)),
                )
            )
            bump("shipping_methods")

    # 8. Orders, Order Items & Status History
    for order in data.get("orders", []):
        customer_id = order.get("customerId")
        resolved_customer_id = customer_id if customer_id in users_by_id else None
        if db.get(Order, order["id"]) is None:
            db.add(
                Order(
                    id=order["id"],
                    order_number=order["orderNumber"],
                    idempotency_key=order.get("idempotencyKey"),
                    customer_id=resolved_customer_id,
                    customer_email=order["customerEmail"],
                    customer_name=order["customerName"],
                    status=order["status"],
                    payment_status=order["paymentStatus"],
                    fulfillment_status=order["fulfillmentStatus"],
                    shipping_address_snapshot=order.get(
                        "shippingAddressSnapshot", {}
                    ),
                    shipping_method_id=order["shippingMethodId"],
                    shipping_method_name=order["shippingMethodName"],
                    subtotal_cents=int(order["subtotalCents"]),
                    shipping_cents=int(order["shippingCents"]),
                    tax_cents=int(order.get("taxCents", 0)),
                    discount_cents=int(order.get("discountCents", 0)),
                    total_cents=int(order["totalCents"]),
                    notes=order.get("notes"),
                    internal_notes=order.get("internalNotes", []),
                    cancelled_at=parse_dt(order.get("cancelledAt")),
                    cancellation_reason=order.get("cancellationReason"),
                    created_at=parse_dt(order.get("createdAt"))
                    or datetime.now(timezone.utc),
                    updated_at=parse_dt(order.get("updatedAt"))
                    or datetime.now(timezone.utc),
                )
            )
            bump("orders")

        for item in order.get("items", []):
            if db.get(OrderItem, item["id"]) is None:
                db.add(
                    OrderItem(
                        id=item["id"],
                        order_id=order["id"],
                        product_id=item["productId"],
                        variant_id=item["variantId"],
                        sku=item["sku"],
                        product_name=item["productName"],
                        variant_title=item["variantTitle"],
                        image_url=item.get("imageUrl", ""),
                        unit_price_cents=int(item["unitPriceCents"]),
                        quantity=int(item["quantity"]),
                        total_cents=int(item["totalCents"]),
                        fulfilled_quantity=int(item.get("fulfilledQuantity", 0)),
                    )
                )
                bump("order_items")

        for hist in order.get("statusHistory", []):
            if db.get(OrderStatusHistory, hist["id"]) is None:
                db.add(
                    OrderStatusHistory(
                        id=hist["id"],
                        order_id=order["id"],
                        status=hist["status"],
                        from_status=hist.get("fromStatus"),
                        to_status=hist.get("toStatus"),
                        reason=hist.get("reason"),
                        note=hist.get("note", ""),
                        actor_name=hist["actorName"],
                        created_at=parse_dt(hist.get("createdAt"))
                        or datetime.now(timezone.utc),
                    )
                )
                bump("order_status_history")
    db.flush()

    # 9. Shipments & Tracking Events
    for shp in data.get("shipments", []):
        if db.get(Shipment, shp["id"]) is None:
            db.add(
                Shipment(
                    id=shp["id"],
                    order_id=shp["orderId"],
                    order_number=shp["orderNumber"],
                    warehouse_id=shp["warehouseId"],
                    carrier=shp["carrier"],
                    tracking_number=shp["trackingNumber"],
                    status=shp["status"],
                    items=shp.get("items", []),
                    shipped_at=parse_dt(shp.get("shippedAt")),
                    estimated_delivery_at=parse_dt(shp.get("estimatedDeliveryAt")),
                    delivered_at=parse_dt(shp.get("deliveredAt")),
                    created_at=parse_dt(shp.get("createdAt"))
                    or datetime.now(timezone.utc),
                )
            )
            bump("shipments")

        for evt in shp.get("events", []):
            if db.get(TrackingEvent, evt["id"]) is None:
                db.add(
                    TrackingEvent(
                        id=evt["id"],
                        shipment_id=shp["id"],
                        status=evt["status"],
                        location=evt["location"],
                        description=evt["description"],
                        occurred_at=parse_dt(evt.get("occurredAt"))
                        or datetime.now(timezone.utc),
                    )
                )
                bump("tracking_events")

    # 10. Returns / RMAs
    for ret in data.get("returnRequests", []):
        customer_id = ret.get("customerId")
        resolved_cust_id = customer_id if customer_id in users_by_id else None
        if db.get(ReturnRequest, ret["id"]) is None:
            db.add(
                ReturnRequest(
                    id=ret["id"],
                    rma_number=ret["rmaNumber"],
                    order_id=ret["orderId"],
                    order_number=ret["orderNumber"],
                    customer_id=resolved_cust_id,
                    customer_name=ret["customerName"],
                    customer_email=ret.get("customerEmail"),
                    reason=ret["reason"],
                    preferred_resolution=ret.get("preferredResolution", "refund"),
                    customer_notes=ret.get("customerNotes"),
                    status=ret["status"],
                    refund_amount_cents=int(ret.get("refundAmountCents", 0)),
                    inspection_condition=ret.get("inspectionCondition"),
                    inspected_warehouse_id=ret.get("inspectedWarehouseId"),
                    inspected_at=parse_dt(ret.get("inspectedAt")),
                    inspected_by=ret.get("inspectedBy"),
                    refund_status=ret.get("refundStatus"),
                    resolution_note=ret.get("resolutionNote"),
                    return_label=ret.get("returnLabel"),
                    activity_log=ret.get("timeline", []),
                    created_at=parse_dt(ret.get("createdAt"))
                    or datetime.now(timezone.utc),
                    updated_at=parse_dt(ret.get("updatedAt"))
                    or datetime.now(timezone.utc),
                )
            )
            bump("returns")

        for idx, item in enumerate(ret.get("items", [])):
            item_id = f"{ret['id']}-ri-{idx + 1}"
            if db.get(ReturnItem, item_id) is None:
                db.add(
                    ReturnItem(
                        id=item_id,
                        return_id=ret["id"],
                        order_item_id=item["orderItemId"],
                        variant_id=item["variantId"],
                        sku=item["sku"],
                        product_name=item["productName"],
                        quantity=int(item["quantity"]),
                        unit_price_cents=int(item["unitPriceCents"]),
                        reason_detail=item.get("reasonDetail"),
                    )
                )
                bump("return_items")

    # 11. Reviews, Q&A & Support Tickets
    for rev in data.get("reviews", []):
        cust_id = rev.get("customerId")
        if db.get(Review, rev["id"]) is None:
            db.add(
                Review(
                    id=rev["id"],
                    product_id=rev["productId"],
                    customer_id=cust_id if cust_id in users_by_id else None,
                    author_name=rev["authorName"],
                    rating=int(rev["rating"]),
                    title=rev["title"],
                    body=rev["body"],
                    verified_purchase=bool(rev.get("verifiedPurchase", False)),
                    status=rev.get("status", "pending"),
                    helpful_count=int(rev.get("helpfulCount", 0)),
                    created_at=parse_dt(rev.get("createdAt"))
                    or datetime.now(timezone.utc),
                )
            )
            bump("reviews")

    for pq in data.get("productQuestions", []):
        cust_id = pq.get("customerId")
        if db.get(ProductQuestion, pq["id"]) is None:
            db.add(
                ProductQuestion(
                    id=pq["id"],
                    product_id=pq["productId"],
                    customer_id=cust_id if cust_id in users_by_id else None,
                    author_name=pq["authorName"],
                    question=pq["question"],
                    answers=pq.get("answers", []),
                    created_at=parse_dt(pq.get("createdAt"))
                    or datetime.now(timezone.utc),
                )
            )
            bump("product_questions")

    for tkt in data.get("supportTickets", []):
        cust_id = tkt.get("customerId")
        staff_id = tkt.get("assignedStaffId")
        if db.get(SupportTicket, tkt["id"]) is None:
            db.add(
                SupportTicket(
                    id=tkt["id"],
                    ticket_number=tkt["ticketNumber"],
                    customer_id=cust_id if cust_id in users_by_id else None,
                    customer_name=tkt["customerName"],
                    customer_email=tkt["customerEmail"],
                    subject=tkt["subject"],
                    category=tkt["category"],
                    priority=tkt.get("priority", "medium"),
                    status=tkt.get("status", "open"),
                    assigned_staff_id=staff_id if staff_id in users_by_id else None,
                    assigned_staff_name=tkt.get("assignedStaffName"),
                    order_number=tkt.get("orderNumber"),
                    rma_number=tkt.get("rmaNumber"),
                    ai_handoff=bool(tkt.get("aiHandoff", False)),
                    created_at=parse_dt(tkt.get("createdAt"))
                    or datetime.now(timezone.utc),
                    updated_at=parse_dt(tkt.get("updatedAt"))
                    or datetime.now(timezone.utc),
                )
            )
            bump("support_tickets")

        for msg in tkt.get("messages", []):
            if db.get(TicketMessage, msg["id"]) is None:
                db.add(
                    TicketMessage(
                        id=msg["id"],
                        ticket_id=tkt["id"],
                        sender_id=msg["senderId"],
                        sender_name=msg["senderName"],
                        sender_type=msg["senderRole"],
                        body=msg["body"],
                        is_internal_note=bool(msg.get("isInternal", False)),
                        created_at=parse_dt(msg.get("createdAt"))
                        or datetime.now(timezone.utc),
                    )
                )
                bump("ticket_messages")

    # 12. CMS Pages, Banners & FAQs
    for page in data.get("cmsPages", []):
        if db.get(CmsPage, page["id"]) is None:
            db.add(
                CmsPage(
                    id=page["id"],
                    slug=page["slug"],
                    title=page["title"],
                    summary=page.get("summary", ""),
                    body=page.get("body", ""),
                    is_published=bool(page.get("isPublished", True)),
                    updated_at=parse_dt(page.get("updatedAt"))
                    or datetime.now(timezone.utc),
                )
            )
            bump("cms_pages")

    for banner in data.get("banners", []):
        if db.get(Banner, banner["id"]) is None:
            db.add(
                Banner(
                    id=banner["id"],
                    title=banner["title"],
                    subtitle=banner.get("subtitle", ""),
                    cta_label=banner["ctaLabel"],
                    cta_href=banner["ctaHref"],
                    image_url=banner["imageUrl"],
                    placement=banner["placement"],
                    is_active=bool(banner.get("isActive", True)),
                    sort_order=int(banner.get("sortOrder", 0)),
                )
            )
            bump("banners")

    for faq in data.get("faqItems", []):
        if db.get(Faq, faq["id"]) is None:
            db.add(
                Faq(
                    id=faq["id"],
                    category=faq["category"],
                    question=faq["question"],
                    answer=faq["answer"],
                    sort_order=int(faq.get("sortOrder", 0)),
                    is_published=bool(faq.get("isPublished", True)),
                )
            )
            bump("faqs")

    # 13. Store Settings Singleton, Audit Logs, AI Prompts & AI Usage Logs
    if db.get(StoreSettings, "default") is None:
        db.add(
            StoreSettings(
                id="default",
                config={
                    "general": {
                        "storeName": "ShopMate Commerce",
                        "supportEmail": "support@shopmate.com",
                        "timezone": "America/New_York",
                        "currency": "USD",
                        "announcementEnabled": True,
                        "announcementText": (
                            "Free Express Upgrade on orders over $175 across all 50 US states."
                        ),
                    },
                    "checkout": {
                        "defaultSimulatedPaymentMode": "auto_paid",
                        "guestCheckoutEnabled": True,
                        "returnWindowDays": 30,
                        "noTax": True,
                        "noPromos": True,
                    },
                    "security": {
                        "minPasswordLength": 12,
                        "staffMfaRequired": True,
                        "customerSessionDays": 30,
                        "staffSessionHours": 8,
                        "ccpaExportEnabled": True,
                    },
                    "ai": {
                        "assistantEnabled": True,
                        "modelName": "shopmate-flash-v1 (Simulated)",
                        "dailyTokenBudget": 250000,
                        "maxToolCallsPerTurn": 3,
                        "piiRedactionEnabled": True,
                        "allowOrderLookup": True,
                        "allowHumanHandoff": True,
                    },
                },
            )
        )
        bump("store_settings")

    for aud in data.get("auditLogs", []):
        if db.get(AuditLog, aud["id"]) is None:
            db.add(
                AuditLog(
                    id=aud["id"],
                    actor_id=aud["actorId"],
                    actor_name=aud["actorName"],
                    actor_role=aud["actorRole"],
                    action=aud["action"],
                    entity_type=aud["entityType"],
                    entity_id=aud["entityId"],
                    summary=aud["summary"],
                    metadata_json=aud.get("metadata"),
                    created_at=parse_dt(aud.get("createdAt"))
                    or datetime.now(timezone.utc),
                )
            )
            bump("audit_logs")

    for prompt in DEFAULT_PROMPTS:
        if db.get(AiPrompt, prompt["id"]) is None:
            db.add(
                AiPrompt(
                    id=prompt["id"],
                    name=prompt["name"],
                    description=prompt["description"],
                    version=prompt["version"],
                    system_prompt=prompt["system_prompt"],
                    temperature=prompt["temperature"],
                    max_tokens=prompt["max_tokens"],
                    updated_by=prompt["updated_by"],
                    updated_at=parse_dt(prompt["updated_at"])
                    or datetime.now(timezone.utc),
                    version_history=prompt["version_history"],
                )
            )
            bump("ai_prompts")

    for ai_rec in data.get("aiUsageRecords", []):
        if db.get(AiUsageLog, ai_rec["id"]) is None:
            uid = ai_rec.get("userId")
            user_type = (
                users_by_id[uid]["userType"] if uid in users_by_id else "guest"
            )
            feature = ai_rec.get("feature", "")
            intent = FEATURE_TO_INTENT.get(feature, "product_search")
            db.add(
                AiUsageLog(
                    id=ai_rec["id"],
                    timestamp=parse_dt(ai_rec.get("createdAt"))
                    or datetime.now(timezone.utc),
                    session_id=f"sess-seed-{ai_rec['id']}",
                    surface=ai_rec.get("surface", "storefront"),
                    user_id=uid,
                    user_type=user_type,
                    intent=intent,
                    model=ai_rec.get("model", "gemini-2.5-flash"),
                    tools_used=[feature] if feature else [],
                    prompt_tokens=int(ai_rec.get("promptTokens", 0)),
                    completion_tokens=int(ai_rec.get("completionTokens", 0)),
                    latency_ms=int(ai_rec.get("latencyMs", 0)),
                    estimated_cost_cents=int(ai_rec.get("estimatedCostCents", 0)),
                    handed_off=(intent == "handoff"),
                    status=ai_rec.get("status", "success"),
                    query_preview=f"Seeded {feature.replace('_', ' ')}",
                )
            )
            bump("ai_usage_logs")

    db.commit()
    return inserted


def main() -> None:
    with SessionLocal() as db:
        summary = seed_database(db)
    print("Seed completed. Newly inserted rows:", summary)


if __name__ == "__main__":
    main()
