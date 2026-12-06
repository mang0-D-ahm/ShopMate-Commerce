from __future__ import annotations

from datetime import datetime, timezone
import re
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session, selectinload

from app.core.config import settings
from app.core.database import get_db
from app.core.deps import get_optional_customer
from app.core.rate_limit import checkout_rate_limit
from app.models.catalog import ProductVariant
from app.models.enums import (
    FulfillmentStatus,
    InventoryMovementType,
    OrderStatus,
    PaymentStatus,
    ProductStatus,
)
from app.models.inventory import InventoryLevel, InventoryMovement, Warehouse
from app.models.orders import (
    Order,
    OrderItem,
    OrderStatusHistory,
    Shipment,
    ShippingMethod,
)
from app.models.system import StoreSettings
from app.models.users import User
from app.routers.storefront_cart import (
    _extract_guest_session_id,
    _load_active_cart,
)
from app.schemas.storefront import (
    CheckoutIn,
    OrderItemOut,
    OrderOut,
    OrderStatusHistoryOut,
    OrderTrackingOut,
    ShipmentOut,
    TrackOrderIn,
    TrackingEventOut,
)
from app.services.storefront_helpers import (
    enum_str,
    resolve_product_primary_image,
)

router = APIRouter(prefix="/v1/store", tags=["Storefront — Checkout & Tracking"])


def _build_shipment_out(shp: Shipment) -> ShipmentOut:
    sorted_events = sorted(shp.events, key=lambda e: e.occurred_at)
    return ShipmentOut(
        id=shp.id,
        orderId=shp.order_id,
        orderNumber=shp.order_number,
        warehouseId=shp.warehouse_id,
        carrier=enum_str(shp.carrier),
        trackingNumber=shp.tracking_number,
        status=enum_str(shp.status),
        items=shp.items or [],
        events=[
            TrackingEventOut(
                id=evt.id,
                status=enum_str(evt.status),
                location=evt.location,
                description=evt.description,
                occurredAt=evt.occurred_at,
            )
            for evt in sorted_events
        ],
        shippedAt=shp.shipped_at,
        estimatedDeliveryAt=shp.estimated_delivery_at,
        deliveredAt=shp.delivered_at,
        createdAt=shp.created_at,
    )


def _build_order_out(order: Order) -> OrderOut:
    sorted_history = sorted(order.status_history, key=lambda h: h.created_at)
    sorted_shipments = sorted(order.shipments, key=lambda s: s.created_at)
    return OrderOut(
        id=order.id,
        orderNumber=order.order_number,
        customerId=order.customer_id,
        customerEmail=order.customer_email,
        customerName=order.customer_name,
        status=enum_str(order.status),
        paymentStatus=enum_str(order.payment_status),
        fulfillmentStatus=enum_str(order.fulfillment_status),
        shippingAddressSnapshot=order.shipping_address_snapshot or {},
        shippingMethodId=order.shipping_method_id,
        shippingMethodName=order.shipping_method_name,
        subtotalCents=order.subtotal_cents,
        shippingCents=order.shipping_cents,
        taxCents=order.tax_cents,
        discountCents=order.discount_cents,
        totalCents=order.total_cents,
        notes=order.notes,
        cancelledAt=order.cancelled_at,
        cancellationReason=order.cancellation_reason,
        createdAt=order.created_at,
        updatedAt=order.updated_at,
        items=[
            OrderItemOut(
                id=item.id,
                orderId=item.order_id,
                productId=item.product_id,
                variantId=item.variant_id,
                sku=item.sku,
                productName=item.product_name,
                variantTitle=item.variant_title,
                imageUrl=item.image_url,
                unitPriceCents=item.unit_price_cents,
                quantity=item.quantity,
                totalCents=item.total_cents,
                fulfilledQuantity=item.fulfilled_quantity,
            )
            for item in order.items
        ],
        statusHistory=[
            OrderStatusHistoryOut(
                id=h.id,
                status=enum_str(h.status),
                fromStatus=h.from_status,
                toStatus=h.to_status,
                reason=h.reason,
                note=h.note,
                actorName=h.actor_name,
                createdAt=h.created_at,
            )
            for h in sorted_history
        ],
        shipments=[_build_shipment_out(s) for s in sorted_shipments],
    )


def _generate_next_order_number(db: Session) -> str:
    max_existing = 100249
    for num in db.scalars(select(Order.order_number)).all():
        match = re.match(r"^SM-(\d+)$", num.strip().upper())
        if match:
            val = int(match.group(1))
            if val < 200000:
                max_existing = max(max_existing, val)
    while True:
        seq_val = int(
            db.execute(text("SELECT nextval('order_number_seq')")).scalar_one()
        )
        if seq_val <= max_existing:
            continue
        candidate = f"SM-{seq_val}"
        if not db.scalar(select(Order.id).where(Order.order_number == candidate)):
            return candidate


def _load_order_with_relations(db: Session, stmt) -> Order | None:
    return db.scalar(
        stmt.options(
            selectinload(Order.items),
            selectinload(Order.status_history),
            selectinload(Order.shipments).selectinload(Shipment.events),
        )
    )


@router.post(
    "/checkout",
    response_model=OrderOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(checkout_rate_limit)],
)
def checkout_order(
    payload: CheckoutIn,
    request: Request,
    response: Response,
    customer: User | None = Depends(get_optional_customer),
    db: Session = Depends(get_db),
) -> OrderOut:
    # 0. Check StoreSettings policy (guest checkout toggle & simulated payment mode)
    store_settings = db.get(StoreSettings, "default")
    checkout_cfg = (
        (store_settings.config or {}).get("checkout", {})
        if store_settings
        else {}
    )
    guest_checkout_enabled = bool(checkout_cfg.get("guestCheckoutEnabled", True))
    if customer is None and not guest_checkout_enabled:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Guest checkout is disabled. Please sign in to place an order.",
        )

    # 1. Idempotency Key enforcement
    idem_key = (
        payload.idempotency_key or request.headers.get("Idempotency-Key") or ""
    ).strip()
    if not idem_key:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="An idempotencyKey (or Idempotency-Key header) is required.",
        )

    existing_order = _load_order_with_relations(
        db, select(Order).where(Order.idempotency_key == idem_key)
    )
    if existing_order is not None:
        response.status_code = status.HTTP_200_OK
        return _build_order_out(existing_order)

    # 2. Load active cart
    guest_sid = _extract_guest_session_id(request)
    cart = _load_active_cart(db, customer, guest_sid)
    if not cart or not cart.items:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Your shopping cart is empty.",
        )

    # 3. Validate active shipping method
    shipping_method = db.get(ShippingMethod, payload.shipping_method_id)
    if not shipping_method or not shipping_method.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Selected shipping method is invalid or inactive.",
        )

    # 4. Aggregate quantities deterministically by variant_id (deadlock prevention)
    qty_by_variant: dict[str, int] = {}
    for item in cart.items:
        qty_by_variant[item.variant_id] = (
            qty_by_variant.get(item.variant_id, 0) + item.quantity
        )
    sorted_variant_ids = sorted(qty_by_variant.keys())

    variants = db.scalars(
        select(ProductVariant)
        .options(selectinload(ProductVariant.product))
        .where(ProductVariant.id.in_(sorted_variant_ids))
    ).all()
    variants_by_id = {v.id: v for v in variants}

    for vid in sorted_variant_ids:
        variant = variants_by_id.get(vid)
        if (
            not variant
            or not variant.product
            or variant.product.status != ProductStatus.ACTIVE.value
        ):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Cart item variant '{vid}' is no longer available for purchase.",
            )

    now = datetime.now(timezone.utc)
    order_id = f"ord-{uuid4().hex[:12]}"
    order_number = _generate_next_order_number(db)
    actor_name = (
        customer.full_name if customer else payload.shipping_address.full_name.strip()
    )

    # 5. Row-locked multi-warehouse stock check & reservation
    for vid in sorted_variant_ids:
        variant = variants_by_id[vid]
        req_qty = qty_by_variant[vid]

        level_rows = db.scalars(
            select(InventoryLevel)
            .join(Warehouse, InventoryLevel.warehouse_id == Warehouse.id)
            .where(InventoryLevel.variant_id == vid)
            .order_by(
                Warehouse.is_primary.desc(),
                (InventoryLevel.on_hand - InventoryLevel.reserved).desc(),
                InventoryLevel.id.asc(),
            )
            .with_for_update(of=InventoryLevel)
        ).all()

        total_avail = sum(max(0, lvl.on_hand - lvl.reserved) for lvl in level_rows)
        if total_avail < req_qty:
            db.rollback()
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={
                    "code": "INSUFFICIENT_STOCK",
                    "message": (
                        f"Insufficient inventory for SKU {variant.sku} "
                        f"({total_avail} available, {req_qty} requested)."
                    ),
                    "variantId": vid,
                    "sku": variant.sku,
                    "availableStock": total_avail,
                    "requestedQuantity": req_qty,
                },
            )

        remaining = req_qty
        for lvl in level_rows:
            avail = max(0, lvl.on_hand - lvl.reserved)
            if avail <= 0:
                continue
            take = min(avail, remaining)
            lvl.reserved += take
            lvl.updated_at = now
            remaining -= take
            db.add(
                InventoryMovement(
                    id=f"mov-{uuid4().hex[:12]}",
                    variant_id=vid,
                    warehouse_id=lvl.warehouse_id,
                    type=InventoryMovementType.RESERVE.value,
                    quantity_delta=-take,
                    reason=f"Reserved stock for order {order_number}",
                    reference_id=order_number,
                    actor_id=customer.id if customer else None,
                    actor_name=actor_name,
                    created_at=now,
                )
            )
            if remaining == 0:
                break

    # 6. Server-side integer-cent pricing & simulated payment mode
    subtotal_cents = 0
    order_items: list[OrderItem] = []
    for cart_item in cart.items:
        variant = variants_by_id[cart_item.variant_id]
        unit_price = variant.price_cents
        line_total = unit_price * cart_item.quantity
        subtotal_cents += line_total
        order_items.append(
            OrderItem(
                id=f"oi-{uuid4().hex[:12]}",
                order_id=order_id,
                product_id=variant.product_id,
                variant_id=variant.id,
                sku=variant.sku,
                product_name=variant.product.name,
                variant_title=variant.title,
                image_url=resolve_product_primary_image(variant.product),
                unit_price_cents=unit_price,
                quantity=cart_item.quantity,
                total_cents=line_total,
                fulfilled_quantity=0,
            )
        )

    shipping_cents = shipping_method.price_cents
    tax_cents = 0
    discount_cents = 0
    total_cents = subtotal_cents + shipping_cents

    default_mode = str(checkout_cfg.get("defaultSimulatedPaymentMode", "auto_paid"))
    effective_mode = (
        payload.payment_mode_override
        if (
            payload.payment_mode_override
            and settings.APP_ENV.lower() == "development"
        )
        else default_mode
    )

    if effective_mode == "manual":
        order_status = OrderStatus.PENDING.value
        payment_status = PaymentStatus.UNPAID.value
        history_note = "Order placed — awaiting simulated manual payment"
    elif effective_mode == "random":
        order_status = OrderStatus.CONFIRMED.value
        payment_status = PaymentStatus.AUTHORIZED.value
        history_note = "Simulated QA payment authorized"
    else:
        order_status = OrderStatus.CONFIRMED.value
        payment_status = PaymentStatus.PAID.value
        history_note = "Simulated payment marked Paid (No-Gateway mode)"

    addr = payload.shipping_address
    address_snapshot = {
        "fullName": addr.full_name.strip(),
        "line1": addr.line1.strip(),
        "line2": addr.line2.strip() if addr.line2 else None,
        "city": addr.city.strip(),
        "state": addr.state,
        "postalCode": addr.postal_code,
        "country": addr.country,
        "phone": addr.phone.strip(),
    }

    order = Order(
        id=order_id,
        order_number=order_number,
        idempotency_key=idem_key,
        customer_id=customer.id if customer else None,
        customer_email=str(payload.email).strip().lower(),
        customer_name=addr.full_name.strip(),
        status=order_status,
        payment_status=payment_status,
        fulfillment_status=FulfillmentStatus.UNFULFILLED.value,
        shipping_address_snapshot=address_snapshot,
        shipping_method_id=shipping_method.id,
        shipping_method_name=shipping_method.name,
        subtotal_cents=subtotal_cents,
        shipping_cents=shipping_cents,
        tax_cents=tax_cents,
        discount_cents=discount_cents,
        total_cents=total_cents,
        notes=payload.notes.strip() if payload.notes else None,
        internal_notes=[],
        created_at=now,
        updated_at=now,
    )
    order.items = order_items
    order.status_history = [
        OrderStatusHistory(
            id=f"osh-{uuid4().hex[:12]}",
            order_id=order_id,
            status=order_status,
            from_status=None,
            to_status=order_status,
            note=history_note,
            actor_name=actor_name,
            created_at=now,
        )
    ]

    db.add(order)

    # Clear caller's cart cleanly within the same atomic commit
    for item in list(cart.items):
        db.delete(item)

    db.commit()

    created_order = _load_order_with_relations(db, select(Order).where(Order.id == order_id))
    assert created_order is not None
    return _build_order_out(created_order)


@router.post("/track", response_model=OrderTrackingOut)
def track_order_public(
    payload: TrackOrderIn,
    db: Session = Depends(get_db),
) -> OrderTrackingOut:
    normalized_num = payload.order_number.strip().upper()
    normalized_email = str(payload.email).strip().lower()

    order = _load_order_with_relations(
        db,
        select(Order).where(
            func.upper(Order.order_number) == normalized_num,
            func.lower(Order.customer_email) == normalized_email,
        ),
    )
    if not order:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Order not found for the provided order number and email.",
        )

    order_out = _build_order_out(order)
    return OrderTrackingOut(
        id=order_out.id,
        orderNumber=order_out.order_number,
        customerName=order_out.customer_name,
        status=order_out.status,
        paymentStatus=order_out.payment_status,
        fulfillmentStatus=order_out.fulfillment_status,
        shippingMethodName=order_out.shipping_method_name,
        shippingAddressSnapshot=order_out.shipping_address_snapshot,
        subtotalCents=order_out.subtotal_cents,
        shippingCents=order_out.shipping_cents,
        taxCents=order_out.tax_cents,
        discountCents=order_out.discount_cents,
        totalCents=order_out.total_cents,
        createdAt=order_out.created_at,
        updatedAt=order_out.updated_at,
        items=order_out.items,
        statusHistory=order_out.status_history,
        shipments=order_out.shipments,
    )
