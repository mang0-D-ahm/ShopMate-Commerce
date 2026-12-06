from __future__ import annotations

from datetime import datetime, timezone
import re
from uuid import uuid4

from fastapi import APIRouter, Body, Depends, HTTPException, Query, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.core.commerce_rules import can_customer_cancel_order
from app.core.database import get_db
from app.core.deps import get_current_customer
from app.core.sanitize import sanitize_html, sanitize_plain
from app.models.account import NotificationPreference, WishlistItem
from app.models.catalog import Product
from app.models.enums import (
    OrderStatus,
    PaymentStatus,
    ProductStatus,
    ReturnStatus,
    ReviewStatus,
    TicketSenderType,
    TicketStatus,
)
from app.models.orders import Order, OrderItem, OrderStatusHistory, Shipment
from app.models.returns import ReturnItem, ReturnRequest
from app.models.support import ProductQuestion, Review, SupportTicket, TicketMessage
from app.models.system import StoreSettings
from app.models.users import Address, User
from app.routers.storefront_checkout import _build_order_out
from app.schemas.account import (
    AddressCreateIn,
    AddressOut,
    AddressUpdateIn,
    CancelOrderIn,
    CcpaExportOut,
    CreateQuestionIn,
    CreateReturnIn,
    CreateReviewIn,
    CreateTicketIn,
    CustomerOrderDetailOut,
    CustomerOrderSummaryOut,
    CustomerReviewOut,
    CustomerTicketOut,
    NotificationPreferencesOut,
    NotificationPreferencesUpdateIn,
    ReturnItemOut,
    ReturnOut,
    TicketMessageOut,
    TicketReplyIn,
    WishlistAddIn,
    WishlistItemOut,
    WishlistRemoveOut,
)
from app.schemas.auth import CustomerUserResponse, MessageResponse
from app.schemas.storefront import ProductQuestionOut
from app.services.inventory_service import release_order_reservations
from app.services.storefront_helpers import (
    enum_str,
    get_variant_available_stock_map,
    resolve_product_primary_image,
)

router = APIRouter(prefix="/v1/account", tags=["Customer Portal"])


def _to_address_out(addr: Address) -> AddressOut:
    return AddressOut(
        id=addr.id,
        userId=addr.user_id,
        label=addr.label,
        fullName=addr.full_name,
        line1=addr.line1,
        line2=addr.line2,
        city=addr.city,
        state=addr.state,
        postalCode=addr.postal_code,
        country=addr.country,
        phone=addr.phone,
        isDefault=addr.is_default,
        createdAt=addr.created_at,
    )


def _to_return_out(ret: ReturnRequest) -> ReturnOut:
    return ReturnOut(
        id=ret.id,
        rmaNumber=ret.rma_number,
        orderId=ret.order_id,
        orderNumber=ret.order_number,
        customerId=ret.customer_id,
        customerName=ret.customer_name,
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
        refundStatus=enum_str(ret.refund_status) if ret.refund_status else None,
        resolutionNote=ret.resolution_note,
        returnLabel=ret.return_label,
        timeline=ret.activity_log or [],
        createdAt=ret.created_at,
        updatedAt=ret.updated_at,
    )


def _to_customer_ticket_out(tkt: SupportTicket) -> CustomerTicketOut:
    public_messages = sorted(
        (m for m in tkt.messages if not m.is_internal_note),
        key=lambda m: m.created_at,
    )
    return CustomerTicketOut(
        id=tkt.id,
        ticketNumber=tkt.ticket_number,
        customerName=tkt.customer_name,
        customerEmail=tkt.customer_email,
        subject=tkt.subject,
        category=enum_str(tkt.category),
        priority=enum_str(tkt.priority),
        status=enum_str(tkt.status),
        orderNumber=tkt.order_number,
        rmaNumber=tkt.rma_number,
        aiHandoff=tkt.ai_handoff,
        messages=[
            TicketMessageOut(
                id=m.id,
                senderId=m.sender_id,
                senderName=m.sender_name,
                senderType=enum_str(m.sender_type),
                body=m.body,
                createdAt=m.created_at,
            )
            for m in public_messages
        ],
        createdAt=tkt.created_at,
        updatedAt=tkt.updated_at,
    )


def _load_owned_order(
    db: Session, customer: User, order_number: str
) -> Order | None:
    normalized = order_number.strip().upper()
    return db.scalar(
        select(Order)
        .options(
            selectinload(Order.items),
            selectinload(Order.status_history),
            selectinload(Order.shipments).selectinload(Shipment.events),
        )
        .where(
            func.upper(Order.order_number) == normalized,
            or_(
                Order.customer_id == customer.id,
                func.lower(Order.customer_email) == customer.email.lower(),
            ),
        )
    )


def _generate_next_rma_number(db: Session) -> str:
    existing = db.scalars(select(ReturnRequest.rma_number)).all()
    max_num = 10020
    for code in existing:
        match = re.match(r"^RMA-(\d+)$", code.strip().upper())
        if match:
            max_num = max(max_num, int(match.group(1)))
    return f"RMA-{max_num + 1}"


def _generate_next_ticket_number(db: Session) -> str:
    existing = db.scalars(select(SupportTicket.ticket_number)).all()
    max_num = 3050
    for code in existing:
        match = re.match(r"^SUP-(\d+)$", code.strip().upper())
        if match:
            max_num = max(max_num, int(match.group(1)))
    return f"SUP-{max_num + 1}"


# ---------------------------------------------------------------------------
# US Address Book
# ---------------------------------------------------------------------------


@router.get("/addresses", response_model=list[AddressOut])
def list_addresses(
    customer: User = Depends(get_current_customer),
    db: Session = Depends(get_db),
) -> list[AddressOut]:
    addresses = db.scalars(
        select(Address)
        .where(Address.user_id == customer.id)
        .order_by(Address.is_default.desc(), Address.created_at.asc())
    ).all()
    return [_to_address_out(a) for a in addresses]


@router.post(
    "/addresses", response_model=AddressOut, status_code=status.HTTP_201_CREATED
)
def create_address(
    payload: AddressCreateIn,
    customer: User = Depends(get_current_customer),
    db: Session = Depends(get_db),
) -> AddressOut:
    existing_all = db.scalars(
        select(Address).where(Address.user_id == customer.id)
    ).all()
    make_default = payload.is_default or len(existing_all) == 0

    if make_default:
        for addr in existing_all:
            addr.is_default = False

    new_addr = Address(
        id=f"addr-{uuid4().hex[:10]}",
        user_id=customer.id,
        label=payload.label.strip() if payload.label else None,
        full_name=payload.full_name.strip(),
        line1=payload.line1.strip(),
        line2=payload.line2.strip() if payload.line2 else None,
        city=payload.city.strip(),
        state=payload.state,
        postal_code=payload.postal_code,
        country="US",
        phone=payload.phone.strip(),
        is_default=make_default,
    )
    db.add(new_addr)
    db.commit()
    db.refresh(new_addr)
    return _to_address_out(new_addr)


@router.patch("/addresses/{address_id}", response_model=AddressOut)
def update_address(
    address_id: str,
    payload: AddressUpdateIn,
    customer: User = Depends(get_current_customer),
    db: Session = Depends(get_db),
) -> AddressOut:
    target = db.scalar(
        select(Address).where(
            Address.id == address_id, Address.user_id == customer.id
        )
    )
    if not target:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Address not found."
        )

    if payload.label is not None:
        target.label = payload.label.strip() or None
    if payload.full_name is not None:
        target.full_name = payload.full_name.strip()
    if payload.line1 is not None:
        target.line1 = payload.line1.strip()
    if payload.line2 is not None:
        target.line2 = payload.line2.strip() or None
    if payload.city is not None:
        target.city = payload.city.strip()
    if payload.state is not None:
        target.state = payload.state
    if payload.postal_code is not None:
        target.postal_code = payload.postal_code
    if payload.phone is not None:
        target.phone = payload.phone.strip()

    if payload.is_default is True:
        others = db.scalars(
            select(Address).where(
                Address.user_id == customer.id, Address.id != target.id
            )
        ).all()
        for other in others:
            other.is_default = False
        target.is_default = True
    elif payload.is_default is False:
        target.is_default = False

    db.commit()
    db.refresh(target)
    return _to_address_out(target)


@router.delete("/addresses/{address_id}", response_model=MessageResponse)
def delete_address(
    address_id: str,
    customer: User = Depends(get_current_customer),
    db: Session = Depends(get_db),
) -> MessageResponse:
    target = db.scalar(
        select(Address).where(
            Address.id == address_id, Address.user_id == customer.id
        )
    )
    if not target:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Address not found."
        )

    was_default = target.is_default
    db.delete(target)
    db.flush()

    if was_default:
        replacement = db.scalar(
            select(Address)
            .where(Address.user_id == customer.id)
            .order_by(Address.created_at.asc())
        )
        if replacement:
            replacement.is_default = True

    db.commit()
    return MessageResponse(message="Address removed.")


# ---------------------------------------------------------------------------
# Orders & Customer Self-Cancellation
# ---------------------------------------------------------------------------


@router.get("/orders", response_model=list[CustomerOrderSummaryOut])
def list_customer_orders(
    customer: User = Depends(get_current_customer),
    db: Session = Depends(get_db),
) -> list[CustomerOrderSummaryOut]:
    orders = db.scalars(
        select(Order)
        .options(selectinload(Order.items))
        .where(
            or_(
                Order.customer_id == customer.id,
                func.lower(Order.customer_email) == customer.email.lower(),
            )
        )
        .order_by(Order.created_at.desc())
    ).all()
    return [
        CustomerOrderSummaryOut(
            id=o.id,
            orderNumber=o.order_number,
            status=enum_str(o.status),
            paymentStatus=enum_str(o.payment_status),
            fulfillmentStatus=enum_str(o.fulfillment_status),
            shippingMethodName=o.shipping_method_name,
            subtotalCents=o.subtotal_cents,
            shippingCents=o.shipping_cents,
            taxCents=o.tax_cents,
            discountCents=o.discount_cents,
            totalCents=o.total_cents,
            itemCount=sum(i.quantity for i in o.items),
            createdAt=o.created_at,
            updatedAt=o.updated_at,
        )
        for o in orders
    ]


@router.get("/orders/{order_number}", response_model=CustomerOrderDetailOut)
def get_customer_order_detail(
    order_number: str,
    customer: User = Depends(get_current_customer),
    db: Session = Depends(get_db),
) -> CustomerOrderDetailOut:
    order = _load_owned_order(db, customer, order_number)
    if not order:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Order not found."
        )
    order_out = _build_order_out(order)
    return CustomerOrderDetailOut(**order_out.model_dump(by_alias=False))


@router.post("/orders/{order_number}/cancel", response_model=CustomerOrderDetailOut)
def cancel_customer_order(
    order_number: str,
    payload: CancelOrderIn,
    customer: User = Depends(get_current_customer),
    db: Session = Depends(get_db),
) -> CustomerOrderDetailOut:
    order = _load_owned_order(db, customer, order_number)
    if not order:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Order not found."
        )

    current_status = enum_str(order.status)
    if not can_customer_cancel_order(current_status):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Order {order.order_number} cannot be cancelled in "
                f"'{current_status}' status (only pending or confirmed orders qualify)."
            ),
        )

    now = datetime.now(timezone.utc)
    release_order_reservations(
        db,
        order=order,
        actor_id=customer.id,
        actor_name=customer.full_name,
        reason=f"Customer cancelled order {order.order_number}: {payload.reason.strip()}",
    )

    order.status = OrderStatus.CANCELLED.value
    order.cancelled_at = now
    order.cancellation_reason = payload.reason.strip()
    order.updated_at = now

    curr_pay = enum_str(order.payment_status)
    if curr_pay == PaymentStatus.PAID.value:
        order.payment_status = PaymentStatus.REFUNDED.value
    elif curr_pay in {PaymentStatus.AUTHORIZED.value, PaymentStatus.UNPAID.value}:
        order.payment_status = PaymentStatus.VOIDED.value

    db.add(
        OrderStatusHistory(
            id=f"osh-{uuid4().hex[:12]}",
            order_id=order.id,
            status=OrderStatus.CANCELLED.value,
            from_status=current_status,
            to_status=OrderStatus.CANCELLED.value,
            reason=payload.reason.strip(),
            note=f"Cancelled by customer: {payload.reason.strip()}",
            actor_name=customer.full_name,
            created_at=now,
        )
    )

    db.commit()
    refreshed = _load_owned_order(db, customer, order.order_number)
    assert refreshed is not None
    order_out = _build_order_out(refreshed)
    return CustomerOrderDetailOut(**order_out.model_dump(by_alias=False))


# ---------------------------------------------------------------------------
# Customer Returns / RMA
# ---------------------------------------------------------------------------


@router.get("/returns", response_model=list[ReturnOut])
def list_customer_returns(
    customer: User = Depends(get_current_customer),
    db: Session = Depends(get_db),
) -> list[ReturnOut]:
    returns = db.scalars(
        select(ReturnRequest)
        .options(selectinload(ReturnRequest.items))
        .where(
            or_(
                ReturnRequest.customer_id == customer.id,
                func.lower(ReturnRequest.customer_email) == customer.email.lower(),
            )
        )
        .order_by(ReturnRequest.created_at.desc())
    ).all()
    return [_to_return_out(r) for r in returns]


@router.get("/returns/{rma_number}", response_model=ReturnOut)
def get_customer_return(
    rma_number: str,
    customer: User = Depends(get_current_customer),
    db: Session = Depends(get_db),
) -> ReturnOut:
    ret = db.scalar(
        select(ReturnRequest)
        .options(selectinload(ReturnRequest.items))
        .where(
            func.upper(ReturnRequest.rma_number) == rma_number.strip().upper(),
            or_(
                ReturnRequest.customer_id == customer.id,
                func.lower(ReturnRequest.customer_email) == customer.email.lower(),
            ),
        )
    )
    if not ret:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Return request not found."
        )
    return _to_return_out(ret)


@router.post("/returns", response_model=ReturnOut, status_code=status.HTTP_201_CREATED)
def create_customer_return(
    payload: CreateReturnIn,
    customer: User = Depends(get_current_customer),
    db: Session = Depends(get_db),
) -> ReturnOut:
    order = _load_owned_order(db, customer, payload.order_number)
    if not order:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Order not found."
        )

    order_status = enum_str(order.status)
    if order_status not in {OrderStatus.DELIVERED.value, OrderStatus.COMPLETED.value}:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Returns can only be requested once an order has been delivered.",
        )

    store_settings = db.get(StoreSettings, "default")
    checkout_cfg = (
        (store_settings.config or {}).get("checkout", {})
        if store_settings
        else {}
    )
    return_window_days = int(checkout_cfg.get("returnWindowDays", 30))
    now = datetime.now(timezone.utc)
    days_since_order = (now - order.created_at).days
    if days_since_order > return_window_days:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"This order exceeds the {return_window_days}-day return window.",
        )

    existing_returns = db.scalars(
        select(ReturnRequest)
        .options(selectinload(ReturnRequest.items))
        .where(
            ReturnRequest.order_id == order.id,
            ReturnRequest.status != ReturnStatus.REJECTED.value,
        )
    ).all()
    already_returned_by_oi: dict[str, int] = {}
    for prev_ret in existing_returns:
        for prev_item in prev_ret.items:
            already_returned_by_oi[prev_item.order_item_id] = (
                already_returned_by_oi.get(prev_item.order_item_id, 0)
                + prev_item.quantity
            )

    order_items_by_id = {oi.id: oi for oi in order.items}
    ret_id = f"ret-{uuid4().hex[:10]}"
    rma_number = _generate_next_rma_number(db)
    return_items: list[ReturnItem] = []
    refund_amount_cents = 0

    for idx, req_item in enumerate(payload.items):
        oi = order_items_by_id.get(req_item.order_item_id)
        if not oi:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Order item '{req_item.order_item_id}' does not belong to {order.order_number}.",
            )
        remaining_returnable = oi.quantity - already_returned_by_oi.get(oi.id, 0)
        if req_item.quantity > remaining_returnable:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    f"Requested return quantity ({req_item.quantity}) exceeds remaining "
                    f"returnable quantity ({max(0, remaining_returnable)}) for {oi.sku}."
                ),
            )
        already_returned_by_oi[oi.id] = (
            already_returned_by_oi.get(oi.id, 0) + req_item.quantity
        )
        refund_amount_cents += oi.unit_price_cents * req_item.quantity
        return_items.append(
            ReturnItem(
                id=f"{ret_id}-ri-{idx + 1}",
                return_id=ret_id,
                order_item_id=oi.id,
                variant_id=oi.variant_id,
                sku=oi.sku,
                product_name=oi.product_name,
                quantity=req_item.quantity,
                unit_price_cents=oi.unit_price_cents,
                reason_detail=req_item.reason_detail,
            )
        )

    new_return = ReturnRequest(
        id=ret_id,
        rma_number=rma_number,
        order_id=order.id,
        order_number=order.order_number,
        customer_id=customer.id,
        customer_name=customer.full_name,
        customer_email=customer.email,
        reason=payload.reason.strip(),
        preferred_resolution=payload.preferred_resolution,
        customer_notes=payload.customer_notes.strip() if payload.customer_notes else None,
        status=ReturnStatus.REQUESTED.value,
        refund_amount_cents=refund_amount_cents,
        activity_log=[
            {
                "id": f"rt-{uuid4().hex[:10]}",
                "status": ReturnStatus.REQUESTED.value,
                "note": f"Customer submitted return request ({payload.preferred_resolution})",
                "actorName": customer.full_name,
                "createdAt": now.isoformat(),
            }
        ],
        created_at=now,
        updated_at=now,
    )
    new_return.items = return_items
    db.add(new_return)
    db.commit()
    db.refresh(new_return)
    return _to_return_out(new_return)


# ---------------------------------------------------------------------------
# Customer Support Tickets
# ---------------------------------------------------------------------------


@router.get("/tickets", response_model=list[CustomerTicketOut])
def list_customer_tickets(
    customer: User = Depends(get_current_customer),
    db: Session = Depends(get_db),
) -> list[CustomerTicketOut]:
    tickets = db.scalars(
        select(SupportTicket)
        .options(selectinload(SupportTicket.messages))
        .where(
            or_(
                SupportTicket.customer_id == customer.id,
                func.lower(SupportTicket.customer_email) == customer.email.lower(),
            )
        )
        .order_by(SupportTicket.updated_at.desc())
    ).all()
    return [_to_customer_ticket_out(t) for t in tickets]


@router.get("/tickets/{ticket_id}", response_model=CustomerTicketOut)
def get_customer_ticket_detail(
    ticket_id: str,
    customer: User = Depends(get_current_customer),
    db: Session = Depends(get_db),
) -> CustomerTicketOut:
    norm = ticket_id.strip().upper()
    ticket = db.scalar(
        select(SupportTicket)
        .options(selectinload(SupportTicket.messages))
        .where(
            or_(
                SupportTicket.id == ticket_id,
                func.upper(SupportTicket.ticket_number) == norm,
            ),
            or_(
                SupportTicket.customer_id == customer.id,
                func.lower(SupportTicket.customer_email) == customer.email.lower(),
            ),
        )
    )
    if not ticket:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Support ticket not found."
        )
    return _to_customer_ticket_out(ticket)


@router.post(
    "/tickets", response_model=CustomerTicketOut, status_code=status.HTTP_201_CREATED
)
def create_customer_ticket(
    payload: CreateTicketIn,
    customer: User = Depends(get_current_customer),
    db: Session = Depends(get_db),
) -> CustomerTicketOut:
    now = datetime.now(timezone.utc)
    tkt_id = f"tkt-{uuid4().hex[:10]}"
    ticket = SupportTicket(
        id=tkt_id,
        ticket_number=_generate_next_ticket_number(db),
        customer_id=customer.id,
        customer_name=customer.full_name,
        customer_email=customer.email,
        subject=sanitize_plain(payload.subject),
        category=payload.category,
        priority=payload.priority,
        status=TicketStatus.OPEN.value,
        order_number=payload.order_number.strip().upper()
        if payload.order_number
        else None,
        rma_number=payload.rma_number.strip().upper()
        if payload.rma_number
        else None,
        ai_handoff=False,
        created_at=now,
        updated_at=now,
    )
    ticket.messages = [
        TicketMessage(
            id=f"tm-{uuid4().hex[:10]}",
            ticket_id=tkt_id,
            sender_id=customer.id,
            sender_name=customer.full_name,
            sender_type=TicketSenderType.CUSTOMER.value,
            body=sanitize_html(payload.message),
            is_internal_note=False,
            created_at=now,
        )
    ]
    db.add(ticket)
    db.commit()
    db.refresh(ticket)
    return _to_customer_ticket_out(ticket)


@router.post("/tickets/{ticket_id}/messages", response_model=CustomerTicketOut)
def reply_customer_ticket(
    ticket_id: str,
    payload: TicketReplyIn,
    customer: User = Depends(get_current_customer),
    db: Session = Depends(get_db),
) -> CustomerTicketOut:
    norm = ticket_id.strip().upper()
    ticket = db.scalar(
        select(SupportTicket)
        .options(selectinload(SupportTicket.messages))
        .where(
            or_(
                SupportTicket.id == ticket_id,
                func.upper(SupportTicket.ticket_number) == norm,
            ),
            or_(
                SupportTicket.customer_id == customer.id,
                func.lower(SupportTicket.customer_email) == customer.email.lower(),
            ),
        )
    )
    if not ticket:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Support ticket not found."
        )

    curr_status = enum_str(ticket.status)
    if curr_status == TicketStatus.CLOSED.value:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Closed tickets cannot receive new replies.",
        )

    now = datetime.now(timezone.utc)
    db.add(
        TicketMessage(
            id=f"tm-{uuid4().hex[:10]}",
            ticket_id=ticket.id,
            sender_id=customer.id,
            sender_name=customer.full_name,
            sender_type=TicketSenderType.CUSTOMER.value,
            body=sanitize_html(payload.body),
            is_internal_note=False,
            created_at=now,
        )
    )
    if curr_status in {
        TicketStatus.PENDING_CUSTOMER.value,
        TicketStatus.RESOLVED.value,
    }:
        ticket.status = TicketStatus.OPEN.value
    ticket.updated_at = now

    db.commit()
    db.refresh(ticket)
    return _to_customer_ticket_out(ticket)


# ---------------------------------------------------------------------------
# Reviews & Product Questions
# ---------------------------------------------------------------------------


@router.get("/reviews", response_model=list[CustomerReviewOut])
def list_customer_reviews(
    customer: User = Depends(get_current_customer),
    db: Session = Depends(get_db),
) -> list[CustomerReviewOut]:
    reviews = db.scalars(
        select(Review)
        .where(Review.customer_id == customer.id)
        .order_by(Review.created_at.desc())
    ).all()
    return [
        CustomerReviewOut(
            id=r.id,
            productId=r.product_id,
            authorName=r.author_name,
            rating=r.rating,
            title=r.title,
            body=r.body,
            verifiedPurchase=r.verified_purchase,
            helpfulCount=r.helpful_count,
            status=enum_str(r.status),
            createdAt=r.created_at,
        )
        for r in reviews
    ]


@router.post(
    "/reviews", response_model=CustomerReviewOut, status_code=status.HTTP_201_CREATED
)
def submit_customer_review(
    payload: CreateReviewIn,
    customer: User = Depends(get_current_customer),
    db: Session = Depends(get_db),
) -> CustomerReviewOut:
    product = db.get(Product, payload.product_id)
    if not product or enum_str(product.status) != ProductStatus.ACTIVE.value:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Product not found."
        )

    delivered_match = db.scalar(
        select(OrderItem.id)
        .join(Order, OrderItem.order_id == Order.id)
        .where(
            OrderItem.product_id == product.id,
            Order.status.in_(
                [OrderStatus.DELIVERED.value, OrderStatus.COMPLETED.value]
            ),
            or_(
                Order.customer_id == customer.id,
                func.lower(Order.customer_email) == customer.email.lower(),
            ),
        )
    )
    verified = delivered_match is not None

    review = Review(
        id=f"rev-{uuid4().hex[:10]}",
        product_id=product.id,
        customer_id=customer.id,
        author_name=customer.full_name,
        rating=payload.rating,
        title=sanitize_plain(payload.title),
        body=sanitize_html(payload.body),
        verified_purchase=verified,
        status=ReviewStatus.PENDING.value,
        helpful_count=0,
        created_at=datetime.now(timezone.utc),
    )
    db.add(review)
    db.commit()
    db.refresh(review)

    return CustomerReviewOut(
        id=review.id,
        productId=review.product_id,
        authorName=review.author_name,
        rating=review.rating,
        title=review.title,
        body=review.body,
        verifiedPurchase=review.verified_purchase,
        helpfulCount=review.helpful_count,
        status=enum_str(review.status),
        createdAt=review.created_at,
    )


@router.post(
    "/questions",
    response_model=ProductQuestionOut,
    status_code=status.HTTP_201_CREATED,
)
def submit_product_question(
    payload: CreateQuestionIn,
    customer: User = Depends(get_current_customer),
    db: Session = Depends(get_db),
) -> ProductQuestionOut:
    product = db.get(Product, payload.product_id)
    if not product or enum_str(product.status) != ProductStatus.ACTIVE.value:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Product not found."
        )

    pq = ProductQuestion(
        id=f"pq-{uuid4().hex[:10]}",
        product_id=product.id,
        customer_id=customer.id,
        author_name=customer.full_name,
        question=sanitize_html(payload.question),
        answers=[],
        created_at=datetime.now(timezone.utc),
    )
    db.add(pq)
    db.commit()
    db.refresh(pq)

    return ProductQuestionOut(
        id=pq.id,
        productId=pq.product_id,
        authorName=pq.author_name,
        question=pq.question,
        answers=pq.answers or [],
        createdAt=pq.created_at,
    )


# ---------------------------------------------------------------------------
# Wishlist & Notification Preferences
# ---------------------------------------------------------------------------


def _hydrate_wishlist_items(
    db: Session, rows: list[WishlistItem]
) -> list[WishlistItemOut]:
    if not rows:
        return []
    product_ids = list({r.product_id for r in rows})
    products = db.scalars(
        select(Product)
        .options(
            selectinload(Product.variants),
            selectinload(Product.brand),
            selectinload(Product.category),
        )
        .where(Product.id.in_(product_ids))
    ).all()
    products_by_id = {p.id: p for p in products}
    all_variant_ids = [v.id for p in products for v in p.variants]
    stock_map = get_variant_available_stock_map(db, all_variant_ids)

    items: list[WishlistItemOut] = []
    for w in rows:
        product = products_by_id.get(w.product_id)
        if not product or enum_str(product.status) != ProductStatus.ACTIVE.value:
            continue
        selected_variant = next(
            (v for v in product.variants if w.variant_id and v.id == w.variant_id),
            None,
        ) or next(
            (v for v in product.variants if v.is_default),
            product.variants[0] if product.variants else None,
        )
        price_cents = (
            selected_variant.price_cents
            if selected_variant
            else (min((v.price_cents for v in product.variants), default=0))
        )
        compare_at = selected_variant.compare_at_cents if selected_variant else None
        avail = (
            sum(stock_map.get(v.id, 0) for v in product.variants)
            if not selected_variant
            else stock_map.get(selected_variant.id, 0)
        )
        items.append(
            WishlistItemOut(
                id=w.id,
                productId=product.id,
                variantId=selected_variant.id if selected_variant else w.variant_id,
                slug=product.slug,
                productName=product.name,
                shortDesc=product.short_desc,
                brandName=product.brand.name if product.brand else "",
                categoryName=product.category.name if product.category else "",
                imageUrl=resolve_product_primary_image(product),
                priceCents=price_cents,
                compareAtCents=compare_at,
                availableStock=avail,
                ratingAvg=product.rating_avg,
                ratingCount=product.rating_count,
                createdAt=w.created_at,
            )
        )
    return items


def _get_or_create_notification_prefs(
    db: Session, user_id: str
) -> NotificationPreference:
    prefs = db.get(NotificationPreference, user_id)
    if prefs is None:
        prefs = NotificationPreference(
            user_id=user_id,
            order_updates=True,
            shipment_updates=True,
            return_updates=True,
            support_replies=True,
            back_in_stock=False,
            marketing_emails=False,
            sms_enabled=False,
            updated_at=datetime.now(timezone.utc),
        )
        db.add(prefs)
        db.commit()
        db.refresh(prefs)
    return prefs


def _to_prefs_out(prefs: NotificationPreference) -> NotificationPreferencesOut:
    return NotificationPreferencesOut(
        userId=prefs.user_id,
        orderUpdates=prefs.order_updates,
        shipmentUpdates=prefs.shipment_updates,
        returnUpdates=prefs.return_updates,
        supportReplies=prefs.support_replies,
        backInStock=prefs.back_in_stock,
        marketingEmails=prefs.marketing_emails,
        smsEnabled=prefs.sms_enabled,
        updatedAt=prefs.updated_at,
    )


@router.get("/wishlist", response_model=list[WishlistItemOut])
def list_wishlist(
    customer: User = Depends(get_current_customer),
    db: Session = Depends(get_db),
) -> list[WishlistItemOut]:
    rows = db.scalars(
        select(WishlistItem)
        .where(WishlistItem.user_id == customer.id)
        .order_by(WishlistItem.created_at.desc())
    ).all()
    return _hydrate_wishlist_items(db, rows)


@router.post(
    "/wishlist/{product_id}",
    response_model=WishlistItemOut,
    status_code=status.HTTP_201_CREATED,
)
def add_to_wishlist(
    product_id: str,
    variant_id: str | None = Query(default=None),
    payload: WishlistAddIn | None = Body(default=None),
    customer: User = Depends(get_current_customer),
    db: Session = Depends(get_db),
) -> WishlistItemOut:
    product = db.scalar(
        select(Product)
        .options(selectinload(Product.variants))
        .where(Product.id == product_id)
    )
    if not product or enum_str(product.status) != ProductStatus.ACTIVE.value:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Active product not found."
        )

    chosen_variant_id = (payload.variant_id if payload else None) or variant_id
    if chosen_variant_id:
        valid_ids = {v.id for v in product.variants}
        if chosen_variant_id not in valid_ids:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Specified variant does not belong to this product.",
            )

    existing = db.scalar(
        select(WishlistItem).where(
            WishlistItem.user_id == customer.id,
            WishlistItem.product_id == product_id,
        )
    )
    if existing is None:
        existing = WishlistItem(
            id=f"wish-{uuid4().hex[:10]}",
            user_id=customer.id,
            product_id=product_id,
            variant_id=chosen_variant_id,
            created_at=datetime.now(timezone.utc),
        )
        db.add(existing)
        db.commit()
        db.refresh(existing)
    elif chosen_variant_id and existing.variant_id != chosen_variant_id:
        existing.variant_id = chosen_variant_id
        db.commit()
        db.refresh(existing)

    hydrated = _hydrate_wishlist_items(db, [existing])
    if not hydrated:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Active product not found."
        )
    return hydrated[0]


@router.delete("/wishlist/{product_id}", response_model=WishlistRemoveOut)
def remove_from_wishlist(
    product_id: str,
    customer: User = Depends(get_current_customer),
    db: Session = Depends(get_db),
) -> WishlistRemoveOut:
    existing = db.scalar(
        select(WishlistItem).where(
            WishlistItem.user_id == customer.id,
            WishlistItem.product_id == product_id,
        )
    )
    if existing is None:
        return WishlistRemoveOut(
            ok=True, removed=False, message="Item was not in wishlist."
        )
    db.delete(existing)
    db.commit()
    return WishlistRemoveOut(
        ok=True, removed=True, message="Removed item from wishlist."
    )


@router.get("/notification-preferences", response_model=NotificationPreferencesOut)
def get_notification_preferences(
    customer: User = Depends(get_current_customer),
    db: Session = Depends(get_db),
) -> NotificationPreferencesOut:
    prefs = _get_or_create_notification_prefs(db, customer.id)
    return _to_prefs_out(prefs)


@router.patch("/notification-preferences", response_model=NotificationPreferencesOut)
def update_notification_preferences(
    payload: NotificationPreferencesUpdateIn,
    customer: User = Depends(get_current_customer),
    db: Session = Depends(get_db),
) -> NotificationPreferencesOut:
    prefs = _get_or_create_notification_prefs(db, customer.id)
    if payload.order_updates is not None:
        prefs.order_updates = payload.order_updates
    if payload.shipment_updates is not None:
        prefs.shipment_updates = payload.shipment_updates
    if payload.return_updates is not None:
        prefs.return_updates = payload.return_updates
    if payload.support_replies is not None:
        prefs.support_replies = payload.support_replies
    if payload.back_in_stock is not None:
        prefs.back_in_stock = payload.back_in_stock
    if payload.marketing_emails is not None:
        prefs.marketing_emails = payload.marketing_emails
    if payload.sms_enabled is not None:
        prefs.sms_enabled = payload.sms_enabled
    prefs.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(prefs)
    return _to_prefs_out(prefs)


# ---------------------------------------------------------------------------
# CCPA Data Export
# ---------------------------------------------------------------------------


@router.get("/privacy/export", response_model=CcpaExportOut)
def export_customer_data(
    customer: User = Depends(get_current_customer),
    db: Session = Depends(get_db),
) -> CcpaExportOut:
    addresses = db.scalars(
        select(Address).where(Address.user_id == customer.id)
    ).all()
    orders = db.scalars(
        select(Order)
        .options(
            selectinload(Order.items),
            selectinload(Order.status_history),
            selectinload(Order.shipments).selectinload(Shipment.events),
        )
        .where(
            or_(
                Order.customer_id == customer.id,
                func.lower(Order.customer_email) == customer.email.lower(),
            )
        )
        .order_by(Order.created_at.desc())
    ).all()
    returns = db.scalars(
        select(ReturnRequest)
        .options(selectinload(ReturnRequest.items))
        .where(
            or_(
                ReturnRequest.customer_id == customer.id,
                func.lower(ReturnRequest.customer_email) == customer.email.lower(),
            )
        )
        .order_by(ReturnRequest.created_at.desc())
    ).all()
    tickets = db.scalars(
        select(SupportTicket)
        .options(selectinload(SupportTicket.messages))
        .where(
            or_(
                SupportTicket.customer_id == customer.id,
                func.lower(SupportTicket.customer_email) == customer.email.lower(),
            )
        )
        .order_by(SupportTicket.created_at.desc())
    ).all()
    reviews = db.scalars(
        select(Review)
        .where(Review.customer_id == customer.id)
        .order_by(Review.created_at.desc())
    ).all()
    wish_rows = db.scalars(
        select(WishlistItem)
        .where(WishlistItem.user_id == customer.id)
        .order_by(WishlistItem.created_at.desc())
    ).all()
    prefs = _get_or_create_notification_prefs(db, customer.id)

    return CcpaExportOut(
        exportedAt=datetime.now(timezone.utc),
        profile=CustomerUserResponse(
            id=customer.id,
            email=customer.email,
            fullName=customer.full_name,
            phone=customer.phone,
            avatarUrl=customer.avatar_url,
            userType=enum_str(customer.user_type),
            status=enum_str(customer.status),
            createdAt=customer.created_at,
            lastLoginAt=customer.last_login_at,
        ),
        addresses=[_to_address_out(a) for a in addresses],
        orders=[_build_order_out(o) for o in orders],
        returns=[_to_return_out(r) for r in returns],
        tickets=[_to_customer_ticket_out(t) for t in tickets],
        reviews=[
            CustomerReviewOut(
                id=r.id,
                productId=r.product_id,
                authorName=r.author_name,
                rating=r.rating,
                title=r.title,
                body=r.body,
                verifiedPurchase=r.verified_purchase,
                helpfulCount=r.helpful_count,
                status=enum_str(r.status),
                createdAt=r.created_at,
            )
            for r in reviews
        ],
        wishlist=_hydrate_wishlist_items(db, wish_rows),
        notificationPreferences=_to_prefs_out(prefs),
    )
