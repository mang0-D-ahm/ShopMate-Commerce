from __future__ import annotations

from datetime import datetime, timezone
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.enums import InventoryMovementType
from app.models.inventory import InventoryLevel, InventoryMovement, Warehouse
from app.models.orders import Order


def _build_reserved_by_variant_warehouse(
    db: Session, order: Order
) -> dict[str, dict[str, int]]:
    movements = db.scalars(
        select(InventoryMovement).where(
            InventoryMovement.reference_id == order.order_number,
            InventoryMovement.type.in_(
                [
                    InventoryMovementType.RESERVE.value,
                    InventoryMovementType.RELEASE.value,
                    InventoryMovementType.COMMIT.value,
                ]
            ),
        )
    ).all()

    net_map: dict[str, dict[str, int]] = {}
    for mov in movements:
        wh_map = net_map.setdefault(mov.variant_id, {})
        if mov.type == InventoryMovementType.RESERVE.value:
            wh_map[mov.warehouse_id] = wh_map.get(mov.warehouse_id, 0) + abs(
                mov.quantity_delta
            )
        elif mov.type in {
            InventoryMovementType.RELEASE.value,
            InventoryMovementType.COMMIT.value,
        }:
            wh_map[mov.warehouse_id] = max(
                0, wh_map.get(mov.warehouse_id, 0) - abs(mov.quantity_delta)
            )
    return net_map


def release_order_reservations(
    db: Session,
    *,
    order: Order,
    actor_id: str | None,
    actor_name: str,
    reason: str,
) -> None:
    now = datetime.now(timezone.utc)
    net_map = _build_reserved_by_variant_warehouse(db, order)

    qty_by_variant: dict[str, int] = {}
    for item in order.items:
        qty_by_variant[item.variant_id] = (
            qty_by_variant.get(item.variant_id, 0) + item.quantity
        )

    for vid in sorted(qty_by_variant.keys()):
        remaining = qty_by_variant[vid]
        if remaining <= 0:
            continue

        levels = db.scalars(
            select(InventoryLevel)
            .join(Warehouse, InventoryLevel.warehouse_id == Warehouse.id)
            .where(InventoryLevel.variant_id == vid)
            .order_by(InventoryLevel.reserved.desc(), InventoryLevel.id.asc())
            .with_for_update(of=InventoryLevel)
        ).all()

        wh_alloc = net_map.get(vid, {})
        if wh_alloc:
            for lvl in levels:
                target_wh_qty = wh_alloc.get(lvl.warehouse_id, 0)
                if target_wh_qty <= 0:
                    continue
                take = min(target_wh_qty, lvl.reserved, remaining)
                if take <= 0:
                    continue
                lvl.reserved -= take
                lvl.updated_at = now
                remaining -= take
                db.add(
                    InventoryMovement(
                        id=f"mov-{uuid4().hex[:12]}",
                        variant_id=vid,
                        warehouse_id=lvl.warehouse_id,
                        type=InventoryMovementType.RELEASE.value,
                        quantity_delta=take,
                        reason=reason,
                        reference_id=order.order_number,
                        actor_id=actor_id,
                        actor_name=actor_name,
                        created_at=now,
                    )
                )
        else:
            for lvl in levels:
                take = min(lvl.reserved, remaining)
                if take <= 0:
                    continue
                lvl.reserved -= take
                lvl.updated_at = now
                remaining -= take
                db.add(
                    InventoryMovement(
                        id=f"mov-{uuid4().hex[:12]}",
                        variant_id=vid,
                        warehouse_id=lvl.warehouse_id,
                        type=InventoryMovementType.RELEASE.value,
                        quantity_delta=take,
                        reason=reason,
                        reference_id=order.order_number,
                        actor_id=actor_id,
                        actor_name=actor_name,
                        created_at=now,
                    )
                )
                if remaining == 0:
                    break


def commit_order_reservations(
    db: Session,
    *,
    order: Order,
    actor_id: str | None,
    actor_name: str,
) -> None:
    existing_commit = db.scalar(
        select(InventoryMovement.id).where(
            InventoryMovement.reference_id == order.order_number,
            InventoryMovement.type == InventoryMovementType.COMMIT.value,
        )
    )
    if existing_commit is not None:
        return

    now = datetime.now(timezone.utc)
    net_map = _build_reserved_by_variant_warehouse(db, order)

    qty_by_variant: dict[str, int] = {}
    for item in order.items:
        qty_by_variant[item.variant_id] = (
            qty_by_variant.get(item.variant_id, 0) + item.quantity
        )

    for vid in sorted(qty_by_variant.keys()):
        remaining = qty_by_variant[vid]
        if remaining <= 0:
            continue

        levels = db.scalars(
            select(InventoryLevel)
            .join(Warehouse, InventoryLevel.warehouse_id == Warehouse.id)
            .where(InventoryLevel.variant_id == vid)
            .order_by(InventoryLevel.reserved.desc(), InventoryLevel.id.asc())
            .with_for_update(of=InventoryLevel)
        ).all()

        wh_alloc = net_map.get(vid, {})
        if wh_alloc:
            for lvl in levels:
                target_wh_qty = wh_alloc.get(lvl.warehouse_id, 0)
                take = min(target_wh_qty, lvl.reserved, lvl.on_hand, remaining)
                if take <= 0:
                    continue
                lvl.reserved -= take
                lvl.on_hand -= take
                lvl.updated_at = now
                remaining -= take
                db.add(
                    InventoryMovement(
                        id=f"mov-{uuid4().hex[:12]}",
                        variant_id=vid,
                        warehouse_id=lvl.warehouse_id,
                        type=InventoryMovementType.COMMIT.value,
                        quantity_delta=-take,
                        reason=f"Committed reserved inventory for processing order {order.order_number}",
                        reference_id=order.order_number,
                        actor_id=actor_id,
                        actor_name=actor_name,
                        created_at=now,
                    )
                )
        else:
            for lvl in levels:
                take = min(lvl.reserved, lvl.on_hand, remaining)
                if take <= 0:
                    continue
                lvl.reserved -= take
                lvl.on_hand -= take
                lvl.updated_at = now
                remaining -= take
                db.add(
                    InventoryMovement(
                        id=f"mov-{uuid4().hex[:12]}",
                        variant_id=vid,
                        warehouse_id=lvl.warehouse_id,
                        type=InventoryMovementType.COMMIT.value,
                        quantity_delta=-take,
                        reason=f"Committed reserved inventory for processing order {order.order_number}",
                        reference_id=order.order_number,
                        actor_id=actor_id,
                        actor_name=actor_name,
                        created_at=now,
                    )
                )
                if remaining == 0:
                    break
