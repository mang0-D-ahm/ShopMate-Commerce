from __future__ import annotations

from datetime import datetime, timezone
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.core.audit import log_audit_event
from app.core.commerce_rules import (
    can_transition_return_status,
    generate_tracking_number,
)
from app.core.database import get_db
from app.core.deps import require_staff_roles
from app.core.rbac import mask_pii_for_role
from app.models.enums import (
    FulfillmentStatus,
    InventoryMovementType,
    PaymentStatus,
    RefundStatus,
    ReturnStatus,
)
from app.models.inventory import InventoryLevel, InventoryMovement, Warehouse
from app.models.orders import Order, OrderStatusHistory
from app.models.returns import ReturnRequest
from app.models.users import User
from app.schemas.account import ReturnItemOut
from app.schemas.admin_ops import (
    AdminReturnOut,
    ReturnInspectIn,
    ReturnRefundIn,
    ReturnTransitionIn,
)
from app.services.storefront_helpers import enum_str

router = APIRouter(prefix="/v1/admin", tags=["Admin — Returns & RMA"])


def _to_admin_return_payload(ret: ReturnRequest, role: object) -> dict[str, object]:
    out = AdminReturnOut(
        id=ret.id,
        rmaNumber=ret.rma_number,
        orderId=ret.order_id,
        orderNumber=ret.order_number,
        customerId=ret.customer_id,
        customerName=ret.customer_name,
        customerEmail=ret.customer_email,
        reason=ret.reason,
        preferredResolution=ret.preferred_resolution,
        customerNotes=ret.customer_notes,
        status=enum_str(ret.status),
        items=[
            ReturnItemOut(
                id=i.id,
                orderItemId=i.order_item_id,
                variantId=i.variant_id,
                sku=i.sku,
                productName=i.product_name,
                quantity=i.quantity,
                unitPriceCents=i.unit_price_cents,
                reasonDetail=i.reason_detail,
            )
            for i in ret.items
        ],
        refundAmountCents=ret.refund_amount_cents,
        inspectionCondition=ret.inspection_condition,
        inspectedWarehouseId=ret.inspected_warehouse_id,
        inspectedAt=ret.inspected_at,
        inspectedBy=ret.inspected_by,
        refundStatus=enum_str(ret.refund_status) if ret.refund_status else None,
        resolutionNote=ret.resolution_note,
        returnLabel=ret.return_label,
        activityLog=ret.activity_log or [],
        createdAt=ret.created_at,
        updatedAt=ret.updated_at,
    ).model_dump(by_alias=True)
    return mask_pii_for_role(enum_str(role), out)


def _load_return(db: Session, rma_number: str) -> ReturnRequest | None:
    return db.scalar(
        select(ReturnRequest)
        .options(selectinload(ReturnRequest.items))
        .where(func.upper(ReturnRequest.rma_number) == rma_number.strip().upper())
    )


@router.get("/returns")
def admin_list_returns(
    q: str | None = Query(default=None),
    status_filter: str | None = Query(default=None, alias="status"),
    staff: User = Depends(
        require_staff_roles(
            "super_admin", "store_manager", "fulfillment", "support", "analyst"
        )
    ),
    db: Session = Depends(get_db),
) -> list[dict[str, object]]:
    stmt = select(ReturnRequest).options(selectinload(ReturnRequest.items))
    if status_filter and status_filter != "all":
        stmt = stmt.where(ReturnRequest.status == status_filter)
    if q and q.strip():
        pat = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                ReturnRequest.rma_number.ilike(pat),
                ReturnRequest.order_number.ilike(pat),
                ReturnRequest.customer_name.ilike(pat),
                ReturnRequest.customer_email.ilike(pat),
            )
        )

    returns = db.scalars(stmt.order_by(ReturnRequest.created_at.desc())).all()
    return [_to_admin_return_payload(r, staff.staff_role) for r in returns]


@router.get("/returns/{rma_number}")
def admin_get_return(
    rma_number: str,
    staff: User = Depends(
        require_staff_roles(
            "super_admin", "store_manager", "fulfillment", "support", "analyst"
        )
    ),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    ret = _load_return(db, rma_number)
    if not ret:
        raise HTTPException(status_code=404, detail="Return request not found.")
    return _to_admin_return_payload(ret, staff.staff_role)


@router.post("/returns/{rma_number}/transition")
def admin_transition_return(
    rma_number: str,
    payload: ReturnTransitionIn,
    staff: User = Depends(
        require_staff_roles("super_admin", "store_manager", "support", "fulfillment")
    ),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    ret = _load_return(db, rma_number)
    if not ret:
        raise HTTPException(status_code=404, detail="Return request not found.")

    curr_status = enum_str(ret.status)
    role_val = enum_str(staff.staff_role)

    if payload.status in {
        ReturnStatus.APPROVED.value,
        ReturnStatus.REJECTED.value,
        ReturnStatus.LABEL_ISSUED.value,
        ReturnStatus.CLOSED.value,
    } and role_val not in {"super_admin", "store_manager", "support"}:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Role '{role_val}' cannot perform return '{payload.status}' transition.",
        )

    if payload.status == ReturnStatus.RECEIVED.value and role_val not in {
        "super_admin",
        "store_manager",
        "fulfillment",
    }:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Role '{role_val}' cannot receive warehouse returns.",
        )

    if not can_transition_return_status(curr_status, payload.status):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Illegal RMA transition: {curr_status} -> {payload.status}.",
        )

    now = datetime.now(timezone.utc)
    ret.status = payload.status
    ret.updated_at = now

    if payload.status == ReturnStatus.LABEL_ISSUED.value:
        seed = int(uuid4().int % 100000)
        ret.return_label = {
            "carrier": payload.carrier,
            "trackingNumber": generate_tracking_number(payload.carrier, seed),
            "destinationWarehouse": "EWR-01",
            "issuedAt": now.isoformat(),
        }

    note = payload.note.strip() or f"RMA transitioned to {payload.status}"
    ret.activity_log = [
        *(ret.activity_log or []),
        {
            "id": f"rt-{uuid4().hex[:10]}",
            "status": payload.status,
            "note": note,
            "actorName": staff.full_name,
            "createdAt": now.isoformat(),
        },
    ]

    log_audit_event(
        db,
        actor=staff,
        action="rma.transition",
        resource_type="ReturnRequest",
        resource_id=ret.rma_number,
        summary=f"Transitioned {ret.rma_number}: {curr_status} -> {payload.status}",
        metadata={"fromStatus": curr_status, "toStatus": payload.status},
    )
    db.commit()
    refreshed = _load_return(db, ret.rma_number)
    assert refreshed is not None
    return _to_admin_return_payload(refreshed, staff.staff_role)


@router.post("/returns/{rma_number}/inspect")
def admin_inspect_return(
    rma_number: str,
    payload: ReturnInspectIn,
    staff: User = Depends(
        require_staff_roles("super_admin", "store_manager", "fulfillment")
    ),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    ret = _load_return(db, rma_number)
    if not ret:
        raise HTTPException(status_code=404, detail="Return request not found.")

    curr_status = enum_str(ret.status)
    if curr_status != ReturnStatus.RECEIVED.value:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Return must be in 'received' status before inspection (currently '{curr_status}').",
        )

    warehouse = None
    if payload.restock_warehouse_id:
        warehouse = db.get(Warehouse, payload.restock_warehouse_id)
        if not warehouse:
            raise HTTPException(status_code=404, detail="Restock warehouse not found.")

    now = datetime.now(timezone.utc)
    ret.inspection_condition = payload.condition
    ret.inspected_warehouse_id = payload.restock_warehouse_id
    ret.inspected_at = now
    ret.inspected_by = staff.full_name
    ret.resolution_note = payload.notes.strip()
    ret.status = payload.outcome
    ret.updated_at = now

    if payload.outcome == ReturnStatus.REFUND_PENDING.value:
        ret.refund_status = RefundStatus.PENDING.value
    elif payload.outcome == ReturnStatus.REJECTED.value:
        ret.refund_status = RefundStatus.CANCELLED.value

    if payload.condition == "resellable" and warehouse is not None:
        for item in ret.items:
            level = db.scalar(
                select(InventoryLevel)
                .where(
                    InventoryLevel.variant_id == item.variant_id,
                    InventoryLevel.warehouse_id == warehouse.id,
                )
                .with_for_update()
            )
            if level is None:
                level = InventoryLevel(
                    id=f"inv-{uuid4().hex[:10]}",
                    variant_id=item.variant_id,
                    warehouse_id=warehouse.id,
                    on_hand=item.quantity,
                    reserved=0,
                    reorder_point=5,
                    updated_at=now,
                )
                db.add(level)
            else:
                level.on_hand += item.quantity
                level.updated_at = now

            db.add(
                InventoryMovement(
                    id=f"mov-{uuid4().hex[:12]}",
                    variant_id=item.variant_id,
                    warehouse_id=warehouse.id,
                    type=InventoryMovementType.RETURN_RESTOCK.value,
                    quantity_delta=item.quantity,
                    reason=f"Restocked resellable RMA {ret.rma_number} at {warehouse.code}",
                    reference_id=ret.rma_number,
                    actor_id=staff.id,
                    actor_name=staff.full_name,
                    created_at=now,
                )
            )

    ret.activity_log = [
        *(ret.activity_log or []),
        {
            "id": f"rt-{uuid4().hex[:10]}",
            "status": ReturnStatus.INSPECTED.value,
            "note": f"Inspected ({payload.condition}): {payload.notes.strip()}",
            "actorName": staff.full_name,
            "createdAt": now.isoformat(),
        },
        {
            "id": f"rt-{uuid4().hex[:10]}",
            "status": payload.outcome,
            "note": f"Inspection outcome set to {payload.outcome}",
            "actorName": staff.full_name,
            "createdAt": now.isoformat(),
        },
    ]

    log_audit_event(
        db,
        actor=staff,
        action="rma.inspect",
        resource_type="ReturnRequest",
        resource_id=ret.rma_number,
        summary=f"Inspected {ret.rma_number} ({payload.condition}) -> {payload.outcome}",
        metadata={
            "condition": payload.condition,
            "outcome": payload.outcome,
            "restockWarehouseId": payload.restock_warehouse_id or "",
        },
    )
    db.commit()
    refreshed = _load_return(db, ret.rma_number)
    assert refreshed is not None
    return _to_admin_return_payload(refreshed, staff.staff_role)


@router.post("/returns/{rma_number}/refund")
def admin_process_return_refund(
    rma_number: str,
    payload: ReturnRefundIn,
    staff: User = Depends(require_staff_roles("super_admin", "store_manager")),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    ret = _load_return(db, rma_number)
    if not ret:
        raise HTTPException(status_code=404, detail="Return request not found.")

    curr_status = enum_str(ret.status)
    if curr_status not in {
        ReturnStatus.REFUND_PENDING.value,
        ReturnStatus.INSPECTED.value,
    }:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot record refund when RMA is in '{curr_status}' status.",
        )

    now = datetime.now(timezone.utc)
    if payload.refund_amount_cents is not None:
        ret.refund_amount_cents = payload.refund_amount_cents
    ret.refund_status = payload.refund_status
    ret.updated_at = now

    if payload.refund_status == RefundStatus.PROCESSED.value:
        ret.status = ReturnStatus.REFUNDED.value

        # Sync linked order payment_status & fulfillment_status
        order = db.scalar(
            select(Order)
            .options(selectinload(Order.items))
            .where(Order.id == ret.order_id)
        )
        if order:
            all_order_returns = db.scalars(
                select(ReturnRequest)
                .options(selectinload(ReturnRequest.items))
                .where(ReturnRequest.order_id == order.id)
            ).all()
            total_refunded_cents = sum(
                r.refund_amount_cents
                for r in all_order_returns
                if r.id == ret.id
                or enum_str(r.status)
                in {ReturnStatus.REFUNDED.value, ReturnStatus.CLOSED.value}
                and enum_str(r.refund_status) == RefundStatus.PROCESSED.value
            )
            total_returned_qty = sum(
                ri.quantity
                for r in all_order_returns
                if r.id == ret.id
                or enum_str(r.status)
                in {ReturnStatus.REFUNDED.value, ReturnStatus.CLOSED.value}
                for ri in r.items
            )
            total_ordered_qty = sum(oi.quantity for oi in order.items)

            if total_refunded_cents >= order.total_cents or (
                total_ordered_qty > 0 and total_returned_qty >= total_ordered_qty
            ):
                order.payment_status = PaymentStatus.REFUNDED.value
                order.fulfillment_status = FulfillmentStatus.RETURNED.value
            else:
                order.payment_status = PaymentStatus.PARTIALLY_REFUNDED.value
                order.fulfillment_status = FulfillmentStatus.PARTIALLY_RETURNED.value

            order.updated_at = now
            db.add(
                OrderStatusHistory(
                    id=f"osh-{uuid4().hex[:12]}",
                    order_id=order.id,
                    status=enum_str(order.status),
                    reason=ret.rma_number,
                    note=f"Simulated refund processed for {ret.rma_number} ({ret.refund_amount_cents} cents)",
                    actor_name=staff.full_name,
                    created_at=now,
                )
            )

    note = payload.note.strip() or f"Simulated refund status: {payload.refund_status}"
    ret.activity_log = [
        *(ret.activity_log or []),
        {
            "id": f"rt-{uuid4().hex[:10]}",
            "status": enum_str(ret.status),
            "note": note,
            "actorName": staff.full_name,
            "createdAt": now.isoformat(),
        },
    ]
    log_audit_event(
        db,
        actor=staff,
        action="rma.refund",
        resource_type="ReturnRequest",
        resource_id=ret.rma_number,
        summary=(
            f"Recorded refund '{payload.refund_status}' ({ret.refund_amount_cents} cents) "
            f"for {ret.rma_number}"
        ),
    )
    db.commit()
    refreshed = _load_return(db, ret.rma_number)
    assert refreshed is not None
    return _to_admin_return_payload(refreshed, staff.staff_role)
