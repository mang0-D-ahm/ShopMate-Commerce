from datetime import datetime
from typing import Any
from sqlalchemy import (
    CheckConstraint,
    DateTime,
    Enum as SAEnum,
    ForeignKey,
    Integer,
    String,
    Text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.core.database import Base
from app.models.enums import RefundStatus, ReturnStatus
from app.models.users import enum_values, utc_now


class ReturnRequest(Base):
    __tablename__ = "returns"
    __table_args__ = (
        CheckConstraint("refund_amount_cents >= 0", name="ck_returns_refund_nonneg"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    rma_number: Mapped[str] = mapped_column(
        String(40), unique=True, index=True, nullable=False
    )
    order_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("orders.id", ondelete="CASCADE"), index=True, nullable=False
    )
    order_number: Mapped[str] = mapped_column(String(40), index=True, nullable=False)
    customer_id: Mapped[str | None] = mapped_column(
        String(64), ForeignKey("users.id", ondelete="SET NULL"), index=True, nullable=True
    )
    customer_name: Mapped[str] = mapped_column(String(200), nullable=False)
    customer_email: Mapped[str | None] = mapped_column(String(255), nullable=True)
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    preferred_resolution: Mapped[str | None] = mapped_column(String(32), nullable=True)
    customer_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(
        SAEnum(ReturnStatus, values_callable=enum_values, native_enum=False, length=32),
        index=True,
        nullable=False,
    )
    refund_amount_cents: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    inspection_condition: Mapped[str | None] = mapped_column(String(40), nullable=True)
    inspected_warehouse_id: Mapped[str | None] = mapped_column(
        String(64), ForeignKey("warehouses.id", ondelete="SET NULL"), nullable=True
    )
    inspected_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    inspected_by: Mapped[str | None] = mapped_column(String(160), nullable=True)
    refund_status: Mapped[str | None] = mapped_column(
        SAEnum(RefundStatus, values_callable=enum_values, native_enum=False, length=24),
        nullable=True,
    )
    resolution_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    return_label: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)
    activity_log: Mapped[list[dict[str, Any]]] = mapped_column(
        JSONB, default=list, nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, index=True, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False
    )

    items: Mapped[list["ReturnItem"]] = relationship(
        back_populates="return_request", cascade="all, delete-orphan"
    )


class ReturnItem(Base):
    __tablename__ = "return_items"
    __table_args__ = (
        CheckConstraint("quantity > 0", name="ck_return_items_qty_pos"),
        CheckConstraint("unit_price_cents >= 0", name="ck_return_items_price_nonneg"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    return_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("returns.id", ondelete="CASCADE"), index=True, nullable=False
    )
    order_item_id: Mapped[str] = mapped_column(String(64), nullable=False)
    variant_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("product_variants.id", ondelete="RESTRICT"), nullable=False
    )
    sku: Mapped[str] = mapped_column(String(80), nullable=False)
    product_name: Mapped[str] = mapped_column(String(240), nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    unit_price_cents: Mapped[int] = mapped_column(Integer, nullable=False)
    reason_detail: Mapped[str | None] = mapped_column(Text, nullable=True)

    return_request: Mapped["ReturnRequest"] = relationship(back_populates="items")
