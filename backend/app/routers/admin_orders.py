from __future__ import annotations

from datetime import datetime, timedelta, timezone
import math
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.core.audit import log_audit_event
from app.core.commerce_rules import (
    can_customer_cancel_order,
    can_transition_order_status,
    generate_tracking_number,
)
from app.core.database import get_db
from app.core.deps import require_permission, require_staff_roles
from app.core.pagination import decode_time_id_cursor, encode_cursor
from app.core.rbac import mask_pii_for_role
from app.models.enums import (
    FulfillmentStatus,
    OrderStatus,
    PaymentStatus,
    ShipmentStatus,
)
from app.models.inventory import Warehouse
from app.models.orders import Order, OrderStatusHistory, Shipment, TrackingEvent
from app.models.users import User
from app.routers.storefront_checkout import _build_order_out, _build_shipment_out
from app.schemas.admin_ops import (
    AddTrackingEventIn,
    AdminOrderOut,
    CreateShipmentIn,
    OrderInternalNoteIn,
    OrderPaymentStatusIn,
    OrderTransitionIn,
)
from app.schemas.storefront import ShipmentOut
from app.services.inventory_service import (
    commit_order_reservations,
    release_order_reservations,
)
from app.services.storefront_helpers import enum_str

router = APIRouter(prefix="/v1/admin", tags=["Admin — Orders & Shipments"])


def _to_admin_order_payload(order: Order, role: object) -> dict[str, object]:
    base = _build_order_out(order).model_dump(by_alias=True)
    base["internalNotes"] = order.internal_notes or []
    out = AdminOrderOut(**base).model_dump(by_alias=True)
    return mask_pii_for_role(enum_str(role), out)


def _to_admin_shipment_payload(shp: Shipment, role: object) -> dict[str, object]:
    out = _build_shipment_out(shp).model_dump(by_alias=True)
    return mask_pii_for_role(enum_str(role), out)


def _load_order(db: Session, order_number: str) -> Order | None:
    return db.scalar(
        select(Order)
        .options(
            selectinload(Order.items),
            selectinload(Order.status_history),
            selectinload(Order.shipments).selectinload(Shipment.events),
        )
        .where(func.upper(Order.order_number) == order_number.strip().upper())
    )


@router.get("/orders")
def admin_list_orders(
    q: str | None = Query(default=None),
    status_filter: str | None = Query(default=None, alias="status"),
    payment_status: str | None = Query(default=None),
    fulfillment_status: str | None = Query(default=None),
    cursor: str | None = Query(default=None),
    limit: int | None = Query(default=None, ge=1, le=100),
    page: int | None = Query(default=None, ge=1),
    page_size: int | None = Query(default=None, ge=1, le=100),
    staff: User = Depends(require_permission("orders", "read")),
    db: Session = Depends(get_db),
) -> list[dict[str, object]] | dict[str, object]:
    base_stmt = select(Order)
    if status_filter and status_filter != "all":
        base_stmt = base_stmt.where(Order.status == status_filter)
    if payment_status and payment_status != "all":
        base_stmt = base_stmt.where(Order.payment_status == payment_status)
    if fulfillment_status and fulfillment_status != "all":
        base_stmt = base_stmt.where(Order.fulfillment_status == fulfillment_status)
    if q and q.strip():
        pat = f"%{q.strip()}%"
        base_stmt = base_stmt.where(
            or_(
                Order.order_number.ilike(pat),
                Order.customer_name.ilike(pat),
                Order.customer_email.ilike(pat),
            )
        )

    use_pagination = any(x is not None for x in (cursor, limit, page, page_size))
    load_opts = (
        selectinload(Order.items),
        selectinload(Order.status_history),
        selectinload(Order.shipments).selectinload(Shipment.events),
    )

    if not use_pagination:
        orders = db.scalars(
            base_stmt.options(*load_opts).order_by(
                Order.created_at.desc(), Order.id.desc()
            )
        ).all()
        return [_to_admin_order_payload(o, staff.staff_role) for o in orders]

    total = int(
        db.scalar(select(func.count()).select_from(base_stmt.subquery())) or 0
    )
    eff_limit = limit or page_size or 25
    eff_page = page or 1
    total_pages = math.ceil(total / eff_limit) if total > 0 else 0

    paged_stmt = base_stmt.options(*load_opts)
    if cursor is not None:
        c_dt, c_id = decode_time_id_cursor(cursor)
        paged_stmt = paged_stmt.where(
            or_(
                Order.created_at < c_dt,
                and_(Order.created_at == c_dt, Order.id < c_id),
            )
        )
        rows = db.scalars(
            paged_stmt.order_by(Order.created_at.desc(), Order.id.desc()).limit(
                eff_limit + 1
            )
        ).all()
        has_more = len(rows) > eff_limit
        page_rows = rows[:eff_limit]
    else:
        offset = (eff_page - 1) * eff_limit
        rows = db.scalars(
            paged_stmt.order_by(Order.created_at.desc(), Order.id.desc())
            .offset(offset)
            .limit(eff_limit + 1)
        ).all()
        has_more = len(rows) > eff_limit
        page_rows = rows[:eff_limit]

    next_cursor = (
        encode_cursor(
            {"ts": page_rows[-1].created_at.isoformat(), "id": page_rows[-1].id}
        )
        if has_more and page_rows
        else None
    )
    return {
        "items": [_to_admin_order_payload(o, staff.staff_role) for o in page_rows],
        "total": total,
        "page": eff_page,
        "pageSize": eff_limit,
        "totalPages": total_pages,
        "nextCursor": next_cursor,
    }


@router.get("/orders/{order_number}")
def admin_get_order(
    order_number: str,
    staff: User = Depends(require_permission("orders", "read")),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    order = _load_order(db, order_number)
    if not order:
        raise HTTPException(status_code=404, detail="Order not found.")
    return _to_admin_order_payload(order, staff.staff_role)


@router.post("/orders/{order_number}/transition")
def admin_transition_order(
    order_number: str,
    payload: OrderTransitionIn,
    staff: User = Depends(
        require_staff_roles("super_admin", "store_manager", "fulfillment", "support")
    ),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    order = _load_order(db, order_number)
    if not order:
        raise HTTPException(status_code=404, detail="Order not found.")

    curr_status = enum_str(order.status)
    role_val = enum_str(staff.staff_role)

    if role_val == "support":
        if payload.status != OrderStatus.CANCELLED.value or not can_customer_cancel_order(
            curr_status
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Support role may only cancel pending or confirmed orders.",
            )

    if not can_transition_order_status(curr_status, payload.status):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Illegal order transition: {curr_status} -> {payload.status}.",
        )

    now = datetime.now(timezone.utc)
    if payload.status == OrderStatus.PROCESSING.value:
        commit_order_reservations(
            db,
            order=order,
            actor_id=staff.id,
            actor_name=staff.full_name,
        )
    elif payload.status == OrderStatus.CANCELLED.value:
        reason_text = (payload.reason or payload.note or "Cancelled by staff").strip()
        release_order_reservations(
            db,
            order=order,
            actor_id=staff.id,
            actor_name=staff.full_name,
            reason=f"Staff cancelled order {order.order_number}: {reason_text}",
        )
        order.cancelled_at = now
        order.cancellation_reason = reason_text
        curr_pay = enum_str(order.payment_status)
        if curr_pay == PaymentStatus.PAID.value:
            order.payment_status = PaymentStatus.REFUNDED.value
        elif curr_pay in {PaymentStatus.AUTHORIZED.value, PaymentStatus.UNPAID.value}:
            order.payment_status = PaymentStatus.VOIDED.value

    order.status = payload.status
    order.updated_at = now

    note_text = payload.note.strip() or f"Order transitioned to {payload.status}"
    db.add(
        OrderStatusHistory(
            id=f"osh-{uuid4().hex[:12]}",
            order_id=order.id,
            status=payload.status,
            from_status=curr_status,
            to_status=payload.status,
            reason=payload.reason,
            note=note_text,
            actor_name=staff.full_name,
            created_at=now,
        )
    )
    log_audit_event(
        db,
        actor=staff,
        action="order.status_transition",
        resource_type="Order",
        resource_id=order.order_number,
        summary=f"Transitioned {order.order_number}: {curr_status} -> {payload.status}",
        metadata={"fromStatus": curr_status, "toStatus": payload.status},
    )
    db.commit()
    refreshed = _load_order(db, order.order_number)
    assert refreshed is not None
    return _to_admin_order_payload(refreshed, staff.staff_role)


@router.patch("/orders/{order_number}/payment-status")
def admin_update_payment_status(
    order_number: str,
    payload: OrderPaymentStatusIn,
    staff: User = Depends(require_staff_roles("super_admin", "store_manager")),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    order = _load_order(db, order_number)
    if not order:
        raise HTTPException(status_code=404, detail="Order not found.")

    prev_pay = enum_str(order.payment_status)
    now = datetime.now(timezone.utc)
    order.payment_status = payload.payment_status
    order.updated_at = now

    note = (
        payload.note.strip()
        or f"Simulated payment status updated {prev_pay} -> {payload.payment_status}"
    )
    db.add(
        OrderStatusHistory(
            id=f"osh-{uuid4().hex[:12]}",
            order_id=order.id,
            status=enum_str(order.status),
            reason="payment_status_update",
            note=note,
            actor_name=staff.full_name,
            created_at=now,
        )
    )
    log_audit_event(
        db,
        actor=staff,
        action="order.payment_status_update",
        resource_type="Order",
        resource_id=order.order_number,
        summary=f"Updated {order.order_number} payment status {prev_pay} -> {payload.payment_status}",
    )
    db.commit()
    refreshed = _load_order(db, order.order_number)
    assert refreshed is not None
    return _to_admin_order_payload(refreshed, staff.staff_role)


@router.post("/orders/{order_number}/notes")
def admin_add_order_note(
    order_number: str,
    payload: OrderInternalNoteIn,
    staff: User = Depends(
        require_staff_roles("super_admin", "store_manager", "support")
    ),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    order = _load_order(db, order_number)
    if not order:
        raise HTTPException(status_code=404, detail="Order not found.")

    now = datetime.now(timezone.utc)
    note_entry = {
        "id": f"onote-{uuid4().hex[:10]}",
        "actorName": staff.full_name,
        "body": payload.body.strip(),
        "createdAt": now.isoformat(),
    }
    order.internal_notes = [*(order.internal_notes or []), note_entry]
    order.updated_at = now

    log_audit_event(
        db,
        actor=staff,
        action="order.internal_note",
        resource_type="Order",
        resource_id=order.order_number,
        summary=f"Added internal staff note to {order.order_number}",
    )
    db.commit()
    refreshed = _load_order(db, order.order_number)
    assert refreshed is not None
    return _to_admin_order_payload(refreshed, staff.staff_role)


# ---------------------------------------------------------------------------
# Shipments & Carrier Tracking Events
# ---------------------------------------------------------------------------


@router.get("/shipments")
def admin_list_shipments(
    q: str | None = Query(default=None),
    carrier: str | None = Query(default=None),
    status_filter: str | None = Query(default=None, alias="status"),
    staff: User = Depends(
        require_staff_roles(
            "super_admin", "store_manager", "fulfillment", "inventory", "analyst"
        )
    ),
    db: Session = Depends(get_db),
) -> list[dict[str, object]]:
    stmt = select(Shipment).options(selectinload(Shipment.events))
    if carrier and carrier != "all":
        stmt = stmt.where(Shipment.carrier == carrier)
    if status_filter and status_filter != "all":
        stmt = stmt.where(Shipment.status == status_filter)
    if q and q.strip():
        pat = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                Shipment.order_number.ilike(pat),
                Shipment.tracking_number.ilike(pat),
                Shipment.warehouse_id.ilike(pat),
            )
        )

    shipments = db.scalars(stmt.order_by(Shipment.created_at.desc())).all()
    return [_to_admin_shipment_payload(s, staff.staff_role) for s in shipments]


@router.post(
    "/orders/{order_number}/shipments",
    response_model=ShipmentOut,
    status_code=status.HTTP_201_CREATED,
)
def admin_create_shipment(
    order_number: str,
    payload: CreateShipmentIn,
    staff: User = Depends(
        require_staff_roles("super_admin", "store_manager", "fulfillment")
    ),
    db: Session = Depends(get_db),
) -> ShipmentOut:
    order = _load_order(db, order_number)
    if not order:
        raise HTTPException(status_code=404, detail="Order not found.")

    curr_order_status = enum_str(order.status)
    if curr_order_status in {
        OrderStatus.PENDING.value,
        OrderStatus.CANCELLED.value,
        OrderStatus.COMPLETED.value,
        OrderStatus.DELIVERED.value,
    }:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot create shipment for order in '{curr_order_status}' status.",
        )

    warehouse = db.get(Warehouse, payload.warehouse_id)
    if not warehouse:
        raise HTTPException(status_code=404, detail="Warehouse not found.")

    # Ensure inventory reservations are committed cleanly when shipping starts
    commit_order_reservations(
        db,
        order=order,
        actor_id=staff.id,
        actor_name=staff.full_name,
    )

    items_by_variant = {oi.variant_id: oi for oi in order.items}
    shipment_items_json: list[dict[str, object]] = []

    for req_item in payload.items:
        oi = items_by_variant.get(req_item.variant_id)
        if not oi:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Variant '{req_item.variant_id}' does not belong to {order.order_number}.",
            )
        remaining = oi.quantity - oi.fulfilled_quantity
        if req_item.quantity > remaining:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    f"Cannot ship {req_item.quantity} of {oi.sku}; only "
                    f"{max(0, remaining)} remaining unfulfilled."
                ),
            )
        oi.fulfilled_quantity += req_item.quantity
        shipment_items_json.append(
            {
                "orderItemId": oi.id,
                "variantId": oi.variant_id,
                "sku": oi.sku,
                "productName": oi.product_name,
                "quantity": req_item.quantity,
            }
        )

    now = datetime.now(timezone.utc)
    seed = int(uuid4().int % 100000)
    tracking_number = (
        payload.tracking_number.strip()
        if payload.tracking_number and payload.tracking_number.strip()
        else generate_tracking_number(payload.carrier, seed)
    )
    shp_id = f"shp-{uuid4().hex[:10]}"

    shipment = Shipment(
        id=shp_id,
        order_id=order.id,
        order_number=order.order_number,
        warehouse_id=warehouse.id,
        carrier=payload.carrier,
        tracking_number=tracking_number,
        status=ShipmentStatus.LABEL_CREATED.value,
        items=shipment_items_json,
        estimated_delivery_at=now + timedelta(days=3),
        created_at=now,
    )
    shipment.events = [
        TrackingEvent(
            id=f"te-{uuid4().hex[:10]}",
            shipment_id=shp_id,
            status=ShipmentStatus.LABEL_CREATED.value,
            location=f"{warehouse.city}, {warehouse.state}",
            description=f"{payload.carrier} shipping label created at {warehouse.code}.",
            occurred_at=now,
        )
    ]
    db.add(shipment)

    all_fulfilled = all(oi.fulfilled_quantity >= oi.quantity for oi in order.items)
    if all_fulfilled:
        order.fulfillment_status = FulfillmentStatus.FULFILLED.value
        next_order_status = OrderStatus.SHIPPED.value
    else:
        order.fulfillment_status = FulfillmentStatus.PARTIALLY_FULFILLED.value
        next_order_status = OrderStatus.PARTIALLY_SHIPPED.value

    order.status = next_order_status
    order.updated_at = now
    db.add(
        OrderStatusHistory(
            id=f"osh-{uuid4().hex[:12]}",
            order_id=order.id,
            status=next_order_status,
            from_status=curr_order_status,
            to_status=next_order_status,
            note=f"Created {payload.carrier} shipment {tracking_number} from {warehouse.code}",
            actor_name=staff.full_name,
            created_at=now,
        )
    )
    log_audit_event(
        db,
        actor=staff,
        action="shipment.create",
        resource_type="Shipment",
        resource_id=shipment.id,
        summary=(
            f"Created shipment {tracking_number} ({payload.carrier}) for "
            f"{order.order_number} from {warehouse.code}"
        ),
        metadata={"orderNumber": order.order_number, "allFulfilled": all_fulfilled},
    )
    db.commit()
    db.refresh(shipment)
    return _build_shipment_out(shipment)


@router.post("/shipments/{shipment_id}/events", response_model=ShipmentOut)
def admin_add_shipment_tracking_event(
    shipment_id: str,
    payload: AddTrackingEventIn,
    staff: User = Depends(
        require_staff_roles("super_admin", "store_manager", "fulfillment")
    ),
    db: Session = Depends(get_db),
) -> ShipmentOut:
    shipment = db.scalar(
        select(Shipment)
        .options(selectinload(Shipment.events))
        .where(Shipment.id == shipment_id)
    )
    if not shipment:
        raise HTTPException(status_code=404, detail="Shipment not found.")

    now = datetime.now(timezone.utc)
    db.add(
        TrackingEvent(
            id=f"te-{uuid4().hex[:10]}",
            shipment_id=shipment.id,
            status=payload.status,
            location=payload.location.strip(),
            description=payload.description.strip(),
            occurred_at=now,
        )
    )
    shipment.status = payload.status
    if payload.status in {
        ShipmentStatus.PICKED_UP.value,
        ShipmentStatus.IN_TRANSIT.value,
    } and not shipment.shipped_at:
        shipment.shipped_at = now
    if payload.status == ShipmentStatus.DELIVERED.value:
        if not shipment.shipped_at:
            shipment.shipped_at = now
        shipment.delivered_at = now

    db.flush()

    order = _load_order(db, shipment.order_number)
    if order and payload.status == ShipmentStatus.DELIVERED.value:
        all_items_fulfilled = all(
            oi.fulfilled_quantity >= oi.quantity for oi in order.items
        )
        all_shipments_delivered = len(order.shipments) > 0 and all(
            enum_str(s.status) == ShipmentStatus.DELIVERED.value
            for s in order.shipments
        )
        curr_order_status = enum_str(order.status)
        if (
            all_items_fulfilled
            and all_shipments_delivered
            and curr_order_status != OrderStatus.DELIVERED.value
        ):
            order.status = OrderStatus.DELIVERED.value
            order.updated_at = now
            db.add(
                OrderStatusHistory(
                    id=f"osh-{uuid4().hex[:12]}",
                    order_id=order.id,
                    status=OrderStatus.DELIVERED.value,
                    from_status=curr_order_status,
                    to_status=OrderStatus.DELIVERED.value,
                    note="All order shipments reached Delivered status",
                    actor_name=staff.full_name,
                    created_at=now,
                )
            )

    log_audit_event(
        db,
        actor=staff,
        action="shipment.tracking_event",
        resource_type="Shipment",
        resource_id=shipment.id,
        summary=(
            f"Recorded '{payload.status}' on {shipment.tracking_number} "
            f"({payload.location.strip()})"
        ),
    )
    db.commit()
    db.refresh(shipment)
    return _build_shipment_out(shipment)
