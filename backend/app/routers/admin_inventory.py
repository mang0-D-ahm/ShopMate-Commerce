from __future__ import annotations

from datetime import datetime, timezone
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.audit import log_audit_event
from app.core.database import get_db
from app.core.deps import require_permission
from app.models.catalog import Product, ProductVariant
from app.models.enums import InventoryMovementType
from app.models.inventory import InventoryLevel, InventoryMovement, Warehouse
from app.models.users import User
from app.schemas.admin_ops import (
    InventoryAdjustIn,
    InventoryLevelOut,
    InventoryMovementOut,
    InventoryReorderPointIn,
    InventoryTransferIn,
    WarehouseCreateIn,
    WarehouseOut,
    WarehouseUpdateIn,
)
from app.schemas.auth import MessageResponse
from app.services.storefront_helpers import enum_str

router = APIRouter(prefix="/v1/admin", tags=["Admin — Inventory & Warehouses"])


def _compute_health(available: int, reorder_point: int) -> str:
    if available <= 0:
        return "out_of_stock"
    if available <= reorder_point:
        return "low_stock"
    return "healthy"


def _serialize_level(
    lvl: InventoryLevel,
    variant: ProductVariant,
    product: Product,
    warehouse: Warehouse,
) -> InventoryLevelOut:
    available = max(0, lvl.on_hand - lvl.reserved)
    return InventoryLevelOut(
        id=lvl.id,
        variantId=lvl.variant_id,
        warehouseId=lvl.warehouse_id,
        warehouseCode=warehouse.code,
        sku=variant.sku,
        productName=product.name,
        variantTitle=variant.title,
        onHand=lvl.on_hand,
        reserved=lvl.reserved,
        available=available,
        reorderPoint=lvl.reorder_point,
        health=_compute_health(available, lvl.reorder_point),
        updatedAt=lvl.updated_at,
    )


@router.get("/inventory", response_model=list[InventoryLevelOut])
def list_inventory_levels(
    warehouse_id: str | None = Query(default=None),
    q: str | None = Query(default=None),
    health: str | None = Query(default=None),
    _staff: User = Depends(require_permission("inventory", "read")),
    db: Session = Depends(get_db),
) -> list[InventoryLevelOut]:
    stmt = (
        select(InventoryLevel, ProductVariant, Product, Warehouse)
        .join(ProductVariant, InventoryLevel.variant_id == ProductVariant.id)
        .join(Product, ProductVariant.product_id == Product.id)
        .join(Warehouse, InventoryLevel.warehouse_id == Warehouse.id)
    )
    if warehouse_id and warehouse_id != "all":
        stmt = stmt.where(InventoryLevel.warehouse_id == warehouse_id)
    if q and q.strip():
        pat = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                ProductVariant.sku.ilike(pat),
                Product.name.ilike(pat),
                ProductVariant.title.ilike(pat),
                Warehouse.code.ilike(pat),
            )
        )

    rows = db.execute(
        stmt.order_by(Warehouse.is_primary.desc(), ProductVariant.sku.asc())
    ).all()

    results: list[InventoryLevelOut] = []
    for lvl, variant, product, warehouse in rows:
        out = _serialize_level(lvl, variant, product, warehouse)
        if health and health != "all" and out.health != health:
            continue
        results.append(out)
    return results


@router.get("/inventory/movements", response_model=list[InventoryMovementOut])
def list_inventory_movements(
    warehouse_id: str | None = Query(default=None),
    movement_type: str | None = Query(default=None, alias="type"),
    q: str | None = Query(default=None),
    _staff: User = Depends(require_permission("inventory", "read")),
    db: Session = Depends(get_db),
) -> list[InventoryMovementOut]:
    stmt = select(InventoryMovement)
    if warehouse_id and warehouse_id != "all":
        stmt = stmt.where(InventoryMovement.warehouse_id == warehouse_id)
    if movement_type and movement_type != "all":
        stmt = stmt.where(InventoryMovement.type == movement_type)
    if q and q.strip():
        pat = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                InventoryMovement.reason.ilike(pat),
                InventoryMovement.reference_id.ilike(pat),
                InventoryMovement.variant_id.ilike(pat),
            )
        )

    rows = db.scalars(stmt.order_by(InventoryMovement.created_at.desc())).all()
    return [
        InventoryMovementOut(
            id=m.id,
            variantId=m.variant_id,
            warehouseId=m.warehouse_id,
            type=enum_str(m.type),
            quantityDelta=m.quantity_delta,
            reason=m.reason,
            referenceId=m.reference_id,
            actorId=m.actor_id,
            actorName=m.actor_name,
            createdAt=m.created_at,
        )
        for m in rows
    ]


@router.post("/inventory/adjust", response_model=InventoryLevelOut)
def adjust_inventory_level(
    payload: InventoryAdjustIn,
    staff: User = Depends(require_permission("inventory", "write")),
    db: Session = Depends(get_db),
) -> InventoryLevelOut:
    variant = db.get(ProductVariant, payload.variant_id)
    if not variant:
        raise HTTPException(status_code=404, detail="Product variant not found.")
    product = db.get(Product, variant.product_id)
    warehouse = db.get(Warehouse, payload.warehouse_id)
    if not warehouse or not product:
        raise HTTPException(status_code=404, detail="Warehouse or product not found.")

    level = db.scalar(
        select(InventoryLevel)
        .where(
            InventoryLevel.variant_id == payload.variant_id,
            InventoryLevel.warehouse_id == payload.warehouse_id,
        )
        .with_for_update()
    )

    now = datetime.now(timezone.utc)
    if level is None:
        if payload.quantity_delta < 0:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Cannot apply negative adjustment to uninitialized warehouse stock.",
            )
        level = InventoryLevel(
            id=f"inv-{uuid4().hex[:10]}",
            variant_id=payload.variant_id,
            warehouse_id=payload.warehouse_id,
            on_hand=payload.quantity_delta,
            reserved=0,
            reorder_point=5,
            updated_at=now,
        )
        db.add(level)
    else:
        next_on_hand = level.on_hand + payload.quantity_delta
        if next_on_hand < 0 or next_on_hand < level.reserved:
            db.rollback()
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    f"Adjustment rejected: resulting onHand ({next_on_hand}) cannot drop "
                    f"below reserved ({level.reserved}) or zero."
                ),
            )
        level.on_hand = next_on_hand
        level.updated_at = now

    db.add(
        InventoryMovement(
            id=f"mov-{uuid4().hex[:12]}",
            variant_id=payload.variant_id,
            warehouse_id=payload.warehouse_id,
            type=payload.movement_type,
            quantity_delta=payload.quantity_delta,
            reason=payload.reason.strip(),
            actor_id=staff.id,
            actor_name=staff.full_name,
            created_at=now,
        )
    )
    log_audit_event(
        db,
        actor=staff,
        action="inventory.adjust",
        resource_type="InventoryLevel",
        resource_id=level.id,
        summary=(
            f"Adjusted {variant.sku} @ {warehouse.code} by {payload.quantity_delta:+d} "
            f"({payload.reason.strip()})"
        ),
        metadata={
            "variantId": variant.id,
            "warehouseId": warehouse.id,
            "delta": payload.quantity_delta,
        },
    )
    db.commit()
    db.refresh(level)
    return _serialize_level(level, variant, product, warehouse)


@router.post("/inventory/transfer", response_model=dict[str, object])
def transfer_inventory(
    payload: InventoryTransferIn,
    staff: User = Depends(require_permission("inventory", "write")),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    if payload.from_warehouse_id == payload.to_warehouse_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Source and destination warehouses must differ.",
        )

    variant = db.get(ProductVariant, payload.variant_id)
    if not variant:
        raise HTTPException(status_code=404, detail="Product variant not found.")
    from_wh = db.get(Warehouse, payload.from_warehouse_id)
    to_wh = db.get(Warehouse, payload.to_warehouse_id)
    if not from_wh or not to_wh:
        raise HTTPException(status_code=404, detail="Source or destination warehouse not found.")

    now = datetime.now(timezone.utc)
    # Deterministic lock order by warehouse_id prevents deadlocks across concurrent transfers
    ordered_wh_ids = sorted([payload.from_warehouse_id, payload.to_warehouse_id])
    locked_rows = db.scalars(
        select(InventoryLevel)
        .where(
            InventoryLevel.variant_id == payload.variant_id,
            InventoryLevel.warehouse_id.in_(ordered_wh_ids),
        )
        .order_by(InventoryLevel.warehouse_id.asc())
        .with_for_update()
    ).all()
    by_wh = {row.warehouse_id: row for row in locked_rows}

    source_lvl = by_wh.get(payload.from_warehouse_id)
    source_avail = (
        max(0, source_lvl.on_hand - source_lvl.reserved) if source_lvl else 0
    )
    if not source_lvl or payload.quantity > source_avail:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Insufficient unreserved stock in {from_wh.code} "
                f"({source_avail} available, {payload.quantity} requested)."
            ),
        )

    dest_lvl = by_wh.get(payload.to_warehouse_id)
    if dest_lvl is None:
        dest_lvl = InventoryLevel(
            id=f"inv-{uuid4().hex[:10]}",
            variant_id=payload.variant_id,
            warehouse_id=payload.to_warehouse_id,
            on_hand=0,
            reserved=0,
            reorder_point=source_lvl.reorder_point,
            updated_at=now,
        )
        db.add(dest_lvl)

    source_lvl.on_hand -= payload.quantity
    source_lvl.updated_at = now
    dest_lvl.on_hand += payload.quantity
    dest_lvl.updated_at = now

    transfer_ref = f"TRF-{uuid4().hex[:8].upper()}"
    db.add(
        InventoryMovement(
            id=f"mov-{uuid4().hex[:12]}",
            variant_id=payload.variant_id,
            warehouse_id=payload.from_warehouse_id,
            type=InventoryMovementType.TRANSFER_OUT.value,
            quantity_delta=-payload.quantity,
            reason=f"Transfer to {to_wh.code}: {payload.reason.strip()}",
            reference_id=transfer_ref,
            actor_id=staff.id,
            actor_name=staff.full_name,
            created_at=now,
        )
    )
    db.add(
        InventoryMovement(
            id=f"mov-{uuid4().hex[:12]}",
            variant_id=payload.variant_id,
            warehouse_id=payload.to_warehouse_id,
            type=InventoryMovementType.TRANSFER_IN.value,
            quantity_delta=payload.quantity,
            reason=f"Transfer from {from_wh.code}: {payload.reason.strip()}",
            reference_id=transfer_ref,
            actor_id=staff.id,
            actor_name=staff.full_name,
            created_at=now,
        )
    )
    log_audit_event(
        db,
        actor=staff,
        action="inventory.transfer",
        resource_type="InventoryMovement",
        resource_id=transfer_ref,
        summary=(
            f"Transferred {payload.quantity} units of {variant.sku} "
            f"{from_wh.code} -> {to_wh.code}"
        ),
        metadata={
            "variantId": variant.id,
            "fromWarehouse": from_wh.code,
            "toWarehouse": to_wh.code,
            "quantity": payload.quantity,
        },
    )
    db.commit()
    return {
        "ok": True,
        "transferReference": transfer_ref,
        "variantId": variant.id,
        "fromWarehouseId": from_wh.id,
        "toWarehouseId": to_wh.id,
        "quantity": payload.quantity,
    }


@router.patch("/inventory/reorder-point", response_model=InventoryLevelOut)
def update_reorder_point(
    payload: InventoryReorderPointIn,
    staff: User = Depends(require_permission("inventory", "write")),
    db: Session = Depends(get_db),
) -> InventoryLevelOut:
    level = db.scalar(
        select(InventoryLevel).where(
            InventoryLevel.variant_id == payload.variant_id,
            InventoryLevel.warehouse_id == payload.warehouse_id,
        )
    )
    if not level:
        raise HTTPException(status_code=404, detail="Inventory level record not found.")

    variant = db.get(ProductVariant, payload.variant_id)
    product = db.get(Product, variant.product_id) if variant else None
    warehouse = db.get(Warehouse, payload.warehouse_id)
    if not variant or not product or not warehouse:
        raise HTTPException(status_code=404, detail="Variant or warehouse not found.")

    level.reorder_point = payload.reorder_point
    level.updated_at = datetime.now(timezone.utc)
    log_audit_event(
        db,
        actor=staff,
        action="inventory.reorder_point",
        resource_type="InventoryLevel",
        resource_id=level.id,
        summary=f"Set reorder point for {variant.sku} @ {warehouse.code} to {payload.reorder_point}",
    )
    db.commit()
    db.refresh(level)
    return _serialize_level(level, variant, product, warehouse)


# ---------------------------------------------------------------------------
# Warehouses CRUD
# ---------------------------------------------------------------------------


@router.get("/warehouses", response_model=list[WarehouseOut])
def list_warehouses(
    _staff: User = Depends(require_permission("inventory", "read")),
    db: Session = Depends(get_db),
) -> list[WarehouseOut]:
    warehouses = db.scalars(
        select(Warehouse).order_by(Warehouse.is_primary.desc(), Warehouse.code.asc())
    ).all()
    return [
        WarehouseOut(
            id=w.id,
            code=w.code,
            name=w.name,
            city=w.city,
            state=w.state,
            isPrimary=w.is_primary,
        )
        for w in warehouses
    ]


@router.post(
    "/warehouses", response_model=WarehouseOut, status_code=status.HTTP_201_CREATED
)
def create_warehouse(
    payload: WarehouseCreateIn,
    staff: User = Depends(require_permission("inventory", "write")),
    db: Session = Depends(get_db),
) -> WarehouseOut:
    norm_code = payload.code.strip().upper()
    if db.scalar(select(Warehouse.id).where(func.upper(Warehouse.code) == norm_code)):
        raise HTTPException(status_code=409, detail="Warehouse code already exists.")

    if payload.is_primary:
        for existing in db.scalars(select(Warehouse).where(Warehouse.is_primary.is_(True))).all():
            existing.is_primary = False

    wh = Warehouse(
        id=f"wh-{uuid4().hex[:8]}",
        code=norm_code,
        name=payload.name.strip(),
        city=payload.city.strip(),
        state=payload.state.strip().upper(),
        is_primary=payload.is_primary,
    )
    db.add(wh)
    log_audit_event(
        db,
        actor=staff,
        action="warehouse.create",
        resource_type="Warehouse",
        resource_id=wh.id,
        summary=f"Created fulfillment hub {wh.code} ({wh.city}, {wh.state})",
    )
    db.commit()
    db.refresh(wh)
    return WarehouseOut(
        id=wh.id,
        code=wh.code,
        name=wh.name,
        city=wh.city,
        state=wh.state,
        isPrimary=wh.is_primary,
    )


@router.patch("/warehouses/{warehouse_id}", response_model=WarehouseOut)
def update_warehouse(
    warehouse_id: str,
    payload: WarehouseUpdateIn,
    staff: User = Depends(require_permission("inventory", "write")),
    db: Session = Depends(get_db),
) -> WarehouseOut:
    wh = db.get(Warehouse, warehouse_id)
    if not wh:
        raise HTTPException(status_code=404, detail="Warehouse not found.")

    if payload.code is not None:
        norm = payload.code.strip().upper()
        if db.scalar(
            select(Warehouse.id).where(
                func.upper(Warehouse.code) == norm, Warehouse.id != warehouse_id
            )
        ):
            raise HTTPException(status_code=409, detail="Warehouse code already exists.")
        wh.code = norm
    if payload.name is not None:
        wh.name = payload.name.strip()
    if payload.city is not None:
        wh.city = payload.city.strip()
    if payload.state is not None:
        wh.state = payload.state.strip().upper()
    if payload.is_primary is True:
        for other in db.scalars(
            select(Warehouse).where(Warehouse.id != warehouse_id, Warehouse.is_primary.is_(True))
        ).all():
            other.is_primary = False
        wh.is_primary = True
    elif payload.is_primary is False:
        other_primary = db.scalar(
            select(Warehouse.id).where(
                Warehouse.id != warehouse_id, Warehouse.is_primary.is_(True)
            )
        )
        if wh.is_primary and not other_primary:
            raise HTTPException(
                status_code=409,
                detail="Cannot unset the sole primary warehouse.",
            )
        wh.is_primary = False

    log_audit_event(
        db,
        actor=staff,
        action="warehouse.update",
        resource_type="Warehouse",
        resource_id=wh.id,
        summary=f"Updated warehouse {wh.code}",
    )
    db.commit()
    db.refresh(wh)
    return WarehouseOut(
        id=wh.id,
        code=wh.code,
        name=wh.name,
        city=wh.city,
        state=wh.state,
        isPrimary=wh.is_primary,
    )


@router.delete("/warehouses/{warehouse_id}", response_model=MessageResponse)
def delete_warehouse(
    warehouse_id: str,
    staff: User = Depends(require_permission("inventory", "write")),
    db: Session = Depends(get_db),
) -> MessageResponse:
    wh = db.get(Warehouse, warehouse_id)
    if not wh:
        raise HTTPException(status_code=404, detail="Warehouse not found.")

    if wh.is_primary:
        other_primary = db.scalar(
            select(Warehouse.id).where(
                Warehouse.id != warehouse_id, Warehouse.is_primary.is_(True)
            )
        )
        if not other_primary:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Cannot delete the sole primary warehouse.",
            )

    active_stock = db.scalar(
        select(InventoryLevel.id).where(
            InventoryLevel.warehouse_id == warehouse_id,
            or_(InventoryLevel.on_hand > 0, InventoryLevel.reserved > 0),
        )
    )
    if active_stock:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot delete warehouse that still holds on-hand or reserved stock.",
        )

    wh_code = wh.code
    db.delete(wh)
    log_audit_event(
        db,
        actor=staff,
        action="warehouse.delete",
        resource_type="Warehouse",
        resource_id=warehouse_id,
        summary=f"Deleted empty warehouse {wh_code}",
    )
    db.commit()
    return MessageResponse(message=f"Deleted warehouse {wh_code}.")
