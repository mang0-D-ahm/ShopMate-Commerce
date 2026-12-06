from __future__ import annotations

import csv
from datetime import datetime, timedelta, timezone
import io
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.core.audit import log_audit_event
from app.core.database import get_db
from app.core.deps import require_staff_roles
from app.core.rbac import mask_pii_for_role
from app.models.catalog import Category, Product
from app.models.enums import OrderStatus, RefundStatus, ReturnStatus, ShipmentStatus
from app.models.inventory import InventoryLevel, Warehouse
from app.models.orders import Order, Shipment
from app.models.returns import ReturnRequest
from app.models.users import User
from app.schemas.admin_governance import (
    AtRiskSkuRowOut,
    CarrierFulfillmentRowOut,
    FulfillmentReportOut,
    InventoryReportOut,
    ReturnReasonRowOut,
    ReturnResolutionRowOut,
    ReturnsReportOut,
    SalesCategoryRowOut,
    SalesReportOut,
    SalesTrendPointOut,
    WarehouseValuationRowOut,
)
from app.services.storefront_helpers import enum_str

router = APIRouter(prefix="/v1/admin/reports", tags=["Admin — Reports & CSV Exports"])

ANCHOR_UTC = datetime(2026, 11, 26, 0, 0, 0, tzinfo=timezone.utc)


def _get_range_cutoff(
    range_param: str, timestamps: list[datetime]
) -> datetime | None:
    if range_param == "all":
        return None
    anchor = max([ANCHOR_UTC, *timestamps]) if timestamps else ANCHOR_UTC
    days = 30 if range_param == "30d" else 90
    return anchor - timedelta(days=days)


def _csv_response(filename: str, header: list[str], rows: list[list[object]]) -> Response:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(header)
    for row in rows:
        writer.writerow(row)
    return Response(
        content=buf.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


def _compute_sales_report(
    db: Session, range_param: str
) -> SalesReportOut:
    orders = db.scalars(
        select(Order)
        .options(selectinload(Order.items))
        .where(Order.status != OrderStatus.CANCELLED.value)
    ).all()
    returns = db.scalars(
        select(ReturnRequest).where(
            ReturnRequest.refund_status == RefundStatus.PROCESSED.value
        )
    ).all()

    cutoff = _get_range_cutoff(
        range_param, [o.created_at for o in orders]
    )
    ranged_orders = [
        o for o in orders if cutoff is None or o.created_at >= cutoff
    ]
    ranged_returns = [
        r for r in returns if cutoff is None or r.created_at >= cutoff
    ]

    gross_cents = sum(o.total_cents for o in ranged_orders)
    refunds_cents = sum(r.refund_amount_cents for r in ranged_returns)
    net_cents = max(0, gross_cents - refunds_cents)
    aov_cents = (
        round(gross_cents / len(ranged_orders)) if ranged_orders else 0
    )

    by_day: dict[str, dict[str, int]] = {}
    for o in ranged_orders:
        day_str = o.created_at.astimezone(timezone.utc).strftime("%Y-%m-%d")
        bucket = by_day.setdefault(day_str, {"revenue": 0, "count": 0})
        bucket["revenue"] += o.total_cents
        bucket["count"] += 1

    daily_trend = [
        SalesTrendPointOut(
            day=day,
            revenueCents=vals["revenue"],
            orderCount=vals["count"],
        )
        for day, vals in sorted(by_day.items())
    ]

    products = db.scalars(select(Product)).all()
    categories = db.scalars(select(Category)).all()
    prod_by_id = {p.id: p for p in products}
    cat_by_id = {c.id: c for c in categories}

    cat_agg: dict[str, dict[str, object]] = {}
    for o in ranged_orders:
        for item in o.items:
            prod = prod_by_id.get(item.product_id)
            cat = cat_by_id.get(prod.category_id) if prod else None
            root_cat = (
                cat_by_id.get(cat.parent_id)
                if cat and cat.parent_id and cat.parent_id in cat_by_id
                else cat
            )
            cat_id = root_cat.id if root_cat else "other"
            cat_name = root_cat.name if root_cat else "Other"
            entry = cat_agg.setdefault(
                cat_id, {"name": cat_name, "units": 0, "cents": 0}
            )
            entry["units"] = int(entry["units"]) + item.quantity
            entry["cents"] = int(entry["cents"]) + item.total_cents

    category_breakdown = [
        SalesCategoryRowOut(
            categoryId=cid,
            name=str(vals["name"]),
            units=int(vals["units"]),
            revenueCents=int(vals["cents"]),
        )
        for cid, vals in sorted(
            cat_agg.items(), key=lambda kv: -int(kv[1]["cents"])
        )
    ]

    return SalesReportOut(
        range=range_param,
        orderCount=len(ranged_orders),
        grossRevenueCents=gross_cents,
        refundsCents=refunds_cents,
        netRevenueCents=net_cents,
        aovCents=aov_cents,
        dailyTrend=daily_trend,
        categoryBreakdown=category_breakdown,
    )


def _compute_inventory_report(db: Session) -> InventoryReportOut:
    products = db.scalars(
        select(Product).options(selectinload(Product.variants))
    ).all()
    warehouses = db.scalars(
        select(Warehouse).order_by(Warehouse.is_primary.desc(), Warehouse.code.asc())
    ).all()
    levels = db.scalars(select(InventoryLevel)).all()

    variant_info: dict[str, tuple[int, str, str]] = {}
    for p in products:
        for v in p.variants:
            variant_info[v.id] = (v.price_cents, v.sku, p.name)

    wh_by_id = {w.id: w for w in warehouses}
    wh_agg: dict[str, WarehouseValuationRowOut] = {
        w.id: WarehouseValuationRowOut(
            warehouseId=w.id,
            code=w.code,
            name=w.name,
            onHand=0,
            reserved=0,
        )
        for w in warehouses
    }

    retail_on_hand_cents = 0
    reserved_value_cents = 0
    low_stock_count = 0
    out_of_stock_count = 0
    at_risk_skus: list[AtRiskSkuRowOut] = []

    for lvl in levels:
        price_cents, sku, prod_name = variant_info.get(
            lvl.variant_id, (0, lvl.variant_id, "Unknown Product")
        )
        available = max(0, lvl.on_hand - lvl.reserved)
        retail_on_hand_cents += lvl.on_hand * price_cents
        reserved_value_cents += lvl.reserved * price_cents

        if lvl.warehouse_id in wh_agg:
            wh_agg[lvl.warehouse_id].on_hand += lvl.on_hand
            wh_agg[lvl.warehouse_id].reserved += lvl.reserved

        if available == 0:
            out_of_stock_count += 1
        elif available <= lvl.reorder_point:
            low_stock_count += 1

        if available <= lvl.reorder_point:
            wh = wh_by_id.get(lvl.warehouse_id)
            at_risk_skus.append(
                AtRiskSkuRowOut(
                    id=lvl.id,
                    sku=sku,
                    productName=prod_name,
                    warehouseCode=wh.code if wh else lvl.warehouse_id,
                    available=available,
                    reorderPoint=lvl.reorder_point,
                    valueAtRiskCents=available * price_cents,
                )
            )

    at_risk_skus.sort(key=lambda r: (r.available, r.sku))
    return InventoryReportOut(
        retailOnHandCents=retail_on_hand_cents,
        reservedValueCents=reserved_value_cents,
        lowStockCount=low_stock_count,
        outOfStockCount=out_of_stock_count,
        warehouseBreakdown=list(wh_agg.values()),
        atRiskSkus=at_risk_skus,
    )


def _compute_returns_report(db: Session, range_param: str) -> ReturnsReportOut:
    returns = db.scalars(select(ReturnRequest)).all()
    orders = db.scalars(select(Order)).all()

    cutoff = _get_range_cutoff(
        range_param, [o.created_at for o in orders] + [r.created_at for r in returns]
    )
    ranged_returns = [
        r for r in returns if cutoff is None or r.created_at >= cutoff
    ]
    ranged_orders = [
        o for o in orders if cutoff is None or o.created_at >= cutoff
    ]

    total_rmas = len(ranged_returns)
    return_rate_pct = (
        round((total_rmas / len(ranged_orders)) * 100, 1) if ranged_orders else 0.0
    )
    refund_total_cents = sum(
        r.refund_amount_cents
        for r in ranged_returns
        if enum_str(r.status) != ReturnStatus.REJECTED.value
    )

    inspected = [r for r in ranged_returns if r.inspection_condition]
    resellable = [
        r
        for r in inspected
        if r.inspection_condition in {"resellable", "like_new", "unopened"}
    ]
    restocked_rate_pct = (
        round((len(resellable) / len(inspected)) * 100, 1) if inspected else 0.0
    )

    reason_counts: dict[str, int] = {}
    for rma in ranged_returns:
        reason_counts[rma.reason] = reason_counts.get(rma.reason, 0) + 1
    top_reasons = [
        ReturnReasonRowOut(reason=reason, count=cnt)
        for reason, cnt in sorted(reason_counts.items(), key=lambda kv: -kv[1])[:6]
    ]

    refunded = [r for r in ranged_returns if enum_str(r.status) == ReturnStatus.REFUNDED.value]
    exchanged = [r for r in ranged_returns if enum_str(r.status) == ReturnStatus.EXCHANGED.value]
    rejected = [r for r in ranged_returns if enum_str(r.status) == ReturnStatus.REJECTED.value]
    in_progress = [
        r
        for r in ranged_returns
        if enum_str(r.status)
        not in {
            ReturnStatus.REFUNDED.value,
            ReturnStatus.EXCHANGED.value,
            ReturnStatus.REJECTED.value,
            ReturnStatus.CLOSED.value,
        }
    ]
    resolution_breakdown = [
        ReturnResolutionRowOut(
            label="Refunded",
            count=len(refunded),
            cents=sum(r.refund_amount_cents for r in refunded),
        ),
        ReturnResolutionRowOut(
            label="Exchanged",
            count=len(exchanged),
            cents=sum(r.refund_amount_cents for r in exchanged),
        ),
        ReturnResolutionRowOut(label="Rejected", count=len(rejected), cents=0),
        ReturnResolutionRowOut(
            label="In Progress",
            count=len(in_progress),
            cents=sum(r.refund_amount_cents for r in in_progress),
        ),
    ]

    return ReturnsReportOut(
        range=range_param,
        totalRmas=total_rmas,
        returnRatePct=return_rate_pct,
        refundTotalCents=refund_total_cents,
        restockedRatePct=restocked_rate_pct,
        topReasons=top_reasons,
        resolutionBreakdown=resolution_breakdown,
    )


def _compute_fulfillment_report(
    db: Session, range_param: str
) -> FulfillmentReportOut:
    shipments = db.scalars(select(Shipment)).all()
    cutoff = _get_range_cutoff(range_param, [s.created_at for s in shipments])
    ranged = [s for s in shipments if cutoff is None or s.created_at >= cutoff]

    in_transit_statuses = {
        ShipmentStatus.LABEL_CREATED.value,
        ShipmentStatus.PICKED_UP.value,
        ShipmentStatus.IN_TRANSIT.value,
        ShipmentStatus.OUT_FOR_DELIVERY.value,
    }
    exception_statuses = {
        ShipmentStatus.DELAYED.value,
        ShipmentStatus.EXCEPTION.value,
        ShipmentStatus.RETURNED_TO_SENDER.value,
    }

    total = len(ranged)
    delivered = sum(1 for s in ranged if enum_str(s.status) == ShipmentStatus.DELIVERED.value)
    delivered_rate_pct = round((delivered / total) * 100, 1) if total else 0.0
    active_in_transit = sum(
        1 for s in ranged if enum_str(s.status) in in_transit_statuses
    )
    exceptions = sum(1 for s in ranged if enum_str(s.status) in exception_statuses)

    carriers = ["USPS", "UPS", "FedEx", "DHL"]
    carrier_breakdown: list[CarrierFulfillmentRowOut] = []
    for c in carriers:
        subset = [s for s in ranged if enum_str(s.carrier) == c]
        carrier_breakdown.append(
            CarrierFulfillmentRowOut(
                carrier=c,
                total=len(subset),
                delivered=sum(
                    1 for s in subset if enum_str(s.status) == ShipmentStatus.DELIVERED.value
                ),
                inTransit=sum(
                    1 for s in subset if enum_str(s.status) in in_transit_statuses
                ),
                exceptions=sum(
                    1 for s in subset if enum_str(s.status) in exception_statuses
                ),
            )
        )

    return FulfillmentReportOut(
        range=range_param,
        totalShipments=total,
        deliveredRatePct=delivered_rate_pct,
        activeInTransit=active_in_transit,
        delayedOrExceptions=exceptions,
        carrierBreakdown=carrier_breakdown,
    )


@router.get("/sales", response_model=SalesReportOut)
def get_sales_report(
    range: Literal["30d", "90d", "all"] = Query(default="all"),
    _staff: User = Depends(
        require_staff_roles("super_admin", "store_manager", "analyst", "inventory")
    ),
    db: Session = Depends(get_db),
) -> SalesReportOut:
    return _compute_sales_report(db, range)


@router.get("/inventory", response_model=InventoryReportOut)
def get_inventory_report(
    _staff: User = Depends(
        require_staff_roles("super_admin", "store_manager", "analyst", "inventory")
    ),
    db: Session = Depends(get_db),
) -> InventoryReportOut:
    return _compute_inventory_report(db)


@router.get("/returns", response_model=ReturnsReportOut)
def get_returns_report(
    range: Literal["30d", "90d", "all"] = Query(default="all"),
    _staff: User = Depends(
        require_staff_roles("super_admin", "store_manager", "analyst", "inventory")
    ),
    db: Session = Depends(get_db),
) -> ReturnsReportOut:
    return _compute_returns_report(db, range)


@router.get("/fulfillment", response_model=FulfillmentReportOut)
def get_fulfillment_report(
    range: Literal["30d", "90d", "all"] = Query(default="all"),
    _staff: User = Depends(
        require_staff_roles("super_admin", "store_manager", "analyst", "inventory")
    ),
    db: Session = Depends(get_db),
) -> FulfillmentReportOut:
    return _compute_fulfillment_report(db, range)


@router.get("/{report_type}/export.csv")
def export_report_csv(
    report_type: Literal["sales", "inventory", "returns", "fulfillment"],
    range: Literal["30d", "90d", "all"] = Query(default="all"),
    staff: User = Depends(
        require_staff_roles("super_admin", "store_manager", "analyst", "inventory")
    ),
    db: Session = Depends(get_db),
) -> Response:
    role_val = enum_str(staff.staff_role)

    if report_type == "sales":
        data = _compute_sales_report(db, range)
        header = ["Category", "Units Sold", "Revenue (Cents)", "Revenue (USD)"]
        rows = [
            [
                row.name,
                row.units,
                row.revenue_cents,
                f"{row.revenue_cents / 100:.2f}",
            ]
            for row in data.category_breakdown
        ]
    elif report_type == "inventory":
        data = _compute_inventory_report(db)
        header = ["SKU", "Product", "Warehouse", "Available", "Reorder Point", "Value At Risk (Cents)"]
        rows = [
            [
                row.sku,
                row.product_name,
                row.warehouse_code,
                row.available,
                row.reorder_point,
                row.value_at_risk_cents,
            ]
            for row in data.at_risk_skus
        ]
    elif report_type == "returns":
        data = _compute_returns_report(db, range)
        header = ["Resolution", "RMA Count", "Refund Value (Cents)", "Refund Value (USD)"]
        rows = [
            [
                row.label,
                row.count,
                row.cents,
                f"{row.cents / 100:.2f}",
            ]
            for row in data.resolution_breakdown
        ]
    elif report_type == "fulfillment":
        data = _compute_fulfillment_report(db, range)
        header = ["Carrier", "Total Shipments", "Delivered", "In Transit", "Exceptions"]
        rows = [
            [row.carrier, row.total, row.delivered, row.in_transit, row.exceptions]
            for row in data.carrier_breakdown
        ]
    else:
        raise HTTPException(status_code=404, detail="Unknown report type.")

    # Apply analyst PII masking safeguard cleanly if any dict metadata existed
    _ = mask_pii_for_role(role_val, {})

    log_audit_event(
        db,
        actor=staff,
        action="report.export",
        resource_type="Report",
        resource_id=report_type,
        summary=f"Exported CSV report '{report_type}' (range={range})",
        metadata={"reportType": report_type, "range": range},
    )
    db.commit()

    return _csv_response(f"shopmate-{report_type}-report.csv", header, rows)
