from __future__ import annotations

from datetime import datetime, timezone
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.core.audit import log_audit_event
from app.core.database import get_db
from app.core.deps import require_permission, require_staff_roles
from app.core.rbac import mask_pii_for_role
from app.core.sanitize import sanitize_html
from app.models.catalog import Product
from app.models.enums import OrderStatus, ReviewStatus, UserStatus, UserType
from app.models.orders import Order, Shipment
from app.models.returns import ReturnRequest
from app.models.support import ProductQuestion, Review, SupportTicket
from app.models.users import Address, User
from app.routers.account import _to_address_out, _to_return_out
from app.routers.storefront_checkout import _build_order_out
from app.schemas.account import CustomerReviewOut
from app.schemas.admin_governance import (
    AdminCustomerDetailOut,
    AdminCustomerSummaryOut,
    AdminProductQuestionOut,
    AdminReviewOut,
    AdminTicketSummaryOut,
    CustomerStatusUpdateIn,
    QuestionAnswerIn,
    ReviewModerationIn,
)
from app.schemas.auth import MessageResponse
from app.services.storefront_helpers import enum_str

router = APIRouter(prefix="/v1/admin", tags=["Admin — Customers & Moderation"])


def _compute_customer_stats(
    orders: list[Order], tickets: list[SupportTicket]
) -> tuple[int, int, int]:
    non_cancelled = [
        o for o in orders if enum_str(o.status) != OrderStatus.CANCELLED.value
    ]
    ltv = sum(o.total_cents for o in non_cancelled)
    return len(orders), ltv, len(tickets)


def _match_customer_orders(db: Session, cust: User) -> list[Order]:
    return db.scalars(
        select(Order)
        .options(
            selectinload(Order.items),
            selectinload(Order.status_history),
            selectinload(Order.shipments).selectinload(Shipment.events),
        )
        .where(
            or_(
                Order.customer_id == cust.id,
                func.lower(Order.customer_email) == cust.email.lower(),
            )
        )
        .order_by(Order.created_at.desc())
    ).all()


def _match_customer_tickets(db: Session, cust: User) -> list[SupportTicket]:
    return db.scalars(
        select(SupportTicket)
        .options(selectinload(SupportTicket.messages))
        .where(
            or_(
                SupportTicket.customer_id == cust.id,
                func.lower(SupportTicket.customer_email) == cust.email.lower(),
            )
        )
        .order_by(SupportTicket.updated_at.desc())
    ).all()


@router.get("/customers")
def admin_list_customers(
    q: str | None = Query(default=None),
    status_filter: str | None = Query(default=None, alias="status"),
    staff: User = Depends(require_permission("customers", "read")),
    db: Session = Depends(get_db),
) -> list[dict[str, object]]:
    stmt = select(User).where(User.user_type == UserType.CUSTOMER.value)
    if status_filter and status_filter != "all":
        stmt = stmt.where(User.status == status_filter)
    if q and q.strip():
        pat = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                User.full_name.ilike(pat),
                User.email.ilike(pat),
                User.id.ilike(pat),
            )
        )

    customers = db.scalars(stmt.order_by(User.created_at.desc())).all()
    all_orders = db.scalars(select(Order)).all()
    all_tickets = db.scalars(select(SupportTicket)).all()

    role_val = enum_str(staff.staff_role)
    results: list[dict[str, object]] = []

    for cust in customers:
        email_lower = cust.email.lower()
        cust_orders = [
            o
            for o in all_orders
            if o.customer_id == cust.id or o.customer_email.lower() == email_lower
        ]
        cust_tickets = [
            t
            for t in all_tickets
            if t.customer_id == cust.id or t.customer_email.lower() == email_lower
        ]
        order_count, ltv_cents, ticket_count = _compute_customer_stats(
            cust_orders, cust_tickets
        )
        summary = AdminCustomerSummaryOut(
            id=cust.id,
            email=cust.email,
            fullName=cust.full_name,
            phone=cust.phone,
            status=enum_str(cust.status),
            statusReason=cust.status_reason,
            orderCount=order_count,
            lifetimeValueCents=ltv_cents,
            ticketCount=ticket_count,
            createdAt=cust.created_at,
            lastLoginAt=cust.last_login_at,
        ).model_dump(by_alias=True)
        results.append(mask_pii_for_role(role_val, summary))

    return results


@router.get("/customers/{customer_id}")
def admin_get_customer_detail(
    customer_id: str,
    staff: User = Depends(require_permission("customers", "read")),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    cust = db.scalar(
        select(User).where(
            User.id == customer_id, User.user_type == UserType.CUSTOMER.value
        )
    )
    if not cust:
        raise HTTPException(status_code=404, detail="Customer not found.")

    addresses = db.scalars(
        select(Address)
        .where(Address.user_id == cust.id)
        .order_by(Address.is_default.desc(), Address.created_at.asc())
    ).all()
    orders = _match_customer_orders(db, cust)
    tickets = _match_customer_tickets(db, cust)
    returns = db.scalars(
        select(ReturnRequest)
        .options(selectinload(ReturnRequest.items))
        .where(
            or_(
                ReturnRequest.customer_id == cust.id,
                func.lower(ReturnRequest.customer_email) == cust.email.lower(),
            )
        )
        .order_by(ReturnRequest.created_at.desc())
    ).all()
    reviews = db.scalars(
        select(Review)
        .where(Review.customer_id == cust.id)
        .order_by(Review.created_at.desc())
    ).all()

    order_count, ltv_cents, ticket_count = _compute_customer_stats(orders, tickets)

    detail = AdminCustomerDetailOut(
        id=cust.id,
        email=cust.email,
        fullName=cust.full_name,
        phone=cust.phone,
        status=enum_str(cust.status),
        statusReason=cust.status_reason,
        orderCount=order_count,
        lifetimeValueCents=ltv_cents,
        ticketCount=ticket_count,
        createdAt=cust.created_at,
        lastLoginAt=cust.last_login_at,
        addresses=[_to_address_out(a) for a in addresses],
        orders=[_build_order_out(o) for o in orders],
        returns=[_to_return_out(r) for r in returns],
        tickets=[
            AdminTicketSummaryOut(
                id=t.id,
                ticketNumber=t.ticket_number,
                customerId=t.customer_id,
                customerName=t.customer_name,
                customerEmail=t.customer_email,
                subject=t.subject,
                category=enum_str(t.category),
                priority=enum_str(t.priority),
                status=enum_str(t.status),
                assignedStaffId=t.assigned_staff_id,
                assignedStaffName=t.assigned_staff_name,
                orderNumber=t.order_number,
                rmaNumber=t.rma_number,
                aiHandoff=t.ai_handoff,
                messageCount=len(t.messages),
                createdAt=t.created_at,
                updatedAt=t.updated_at,
            )
            for t in tickets
        ],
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
    ).model_dump(by_alias=True)

    return mask_pii_for_role(enum_str(staff.staff_role), detail)


@router.patch("/customers/{customer_id}/status")
def admin_update_customer_status(
    customer_id: str,
    payload: CustomerStatusUpdateIn,
    staff: User = Depends(require_staff_roles("super_admin", "store_manager")),
    db: Session = Depends(get_db),
) -> AdminCustomerSummaryOut:
    cust = db.scalar(
        select(User).where(
            User.id == customer_id, User.user_type == UserType.CUSTOMER.value
        )
    )
    if not cust:
        raise HTTPException(status_code=404, detail="Customer not found.")

    if enum_str(cust.status) == UserStatus.DELETED.value:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Deleted customer accounts cannot be reactivated.",
        )

    prev_status = enum_str(cust.status)
    cust.status = payload.status
    cust.status_reason = payload.reason.strip() if payload.reason else None

    log_audit_event(
        db,
        actor=staff,
        action="customer.status_update",
        resource_type="UserProfile",
        resource_id=cust.id,
        summary=f"Updated customer {cust.email} status {prev_status} -> {payload.status}",
        metadata={"fromStatus": prev_status, "toStatus": payload.status},
    )
    db.commit()
    db.refresh(cust)

    orders = _match_customer_orders(db, cust)
    tickets = _match_customer_tickets(db, cust)
    order_count, ltv_cents, ticket_count = _compute_customer_stats(orders, tickets)

    return AdminCustomerSummaryOut(
        id=cust.id,
        email=cust.email,
        fullName=cust.full_name,
        phone=cust.phone,
        status=enum_str(cust.status),
        statusReason=cust.status_reason,
        orderCount=order_count,
        lifetimeValueCents=ltv_cents,
        ticketCount=ticket_count,
        createdAt=cust.created_at,
        lastLoginAt=cust.last_login_at,
    )


# ---------------------------------------------------------------------------
# Reviews & Q&A Moderation
# ---------------------------------------------------------------------------


@router.get("/reviews", response_model=list[AdminReviewOut])
def admin_list_reviews(
    status_filter: str | None = Query(default=None, alias="status"),
    rating: int | None = Query(default=None, ge=1, le=5),
    q: str | None = Query(default=None),
    _staff: User = Depends(require_permission("reviews", "read")),
    db: Session = Depends(get_db),
) -> list[AdminReviewOut]:
    stmt = select(Review, Product.name).join(
        Product, Review.product_id == Product.id
    )
    if status_filter and status_filter != "all":
        stmt = stmt.where(Review.status == status_filter)
    if rating is not None:
        stmt = stmt.where(Review.rating == rating)
    if q and q.strip():
        pat = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                Product.name.ilike(pat),
                Review.author_name.ilike(pat),
                Review.title.ilike(pat),
                Review.body.ilike(pat),
            )
        )

    rows = db.execute(stmt.order_by(Review.created_at.desc())).all()
    return [
        AdminReviewOut(
            id=r.id,
            productId=r.product_id,
            productName=prod_name,
            customerId=r.customer_id,
            authorName=r.author_name,
            rating=r.rating,
            title=r.title,
            body=r.body,
            verifiedPurchase=r.verified_purchase,
            status=enum_str(r.status),
            helpfulCount=r.helpful_count,
            createdAt=r.created_at,
        )
        for r, prod_name in rows
    ]


@router.patch("/reviews/{review_id}", response_model=AdminReviewOut)
def admin_moderate_review(
    review_id: str,
    payload: ReviewModerationIn,
    request: Request,
    staff: User = Depends(require_permission("reviews", "write")),
    db: Session = Depends(get_db),
) -> AdminReviewOut:
    review = db.get(Review, review_id)
    if not review:
        raise HTTPException(status_code=404, detail="Review not found.")

    product = db.get(Product, review.product_id)
    prev_status = enum_str(review.status)
    # Map 'hidden' cleanly to ReviewStatus.REJECTED for DB constraint compatibility
    target_status = (
        ReviewStatus.REJECTED.value if payload.status == "hidden" else payload.status
    )
    review.status = target_status

    log_audit_event(
        db,
        actor=staff,
        action="review.moderate",
        resource_type="Review",
        resource_id=review.id,
        summary=f"Moderated review '{review.title}' ({prev_status} -> {target_status})",
        metadata={"requestedStatus": payload.status, "appliedStatus": target_status},
        before={"status": prev_status},
        after={"status": target_status},
        request=request,
    )
    db.commit()
    db.refresh(review)

    return AdminReviewOut(
        id=review.id,
        productId=review.product_id,
        productName=product.name if product else review.product_id,
        customerId=review.customer_id,
        authorName=review.author_name,
        rating=review.rating,
        title=review.title,
        body=review.body,
        verifiedPurchase=review.verified_purchase,
        status=enum_str(review.status),
        helpfulCount=review.helpful_count,
        createdAt=review.created_at,
    )


@router.get("/questions", response_model=list[AdminProductQuestionOut])
def admin_list_questions(
    unanswered_only: bool = Query(default=False),
    q: str | None = Query(default=None),
    _staff: User = Depends(require_permission("reviews", "read")),
    db: Session = Depends(get_db),
) -> list[AdminProductQuestionOut]:
    stmt = select(ProductQuestion, Product.name).join(
        Product, ProductQuestion.product_id == Product.id
    )
    if q and q.strip():
        pat = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                Product.name.ilike(pat),
                ProductQuestion.author_name.ilike(pat),
                ProductQuestion.question.ilike(pat),
            )
        )

    rows = db.execute(stmt.order_by(ProductQuestion.created_at.desc())).all()
    results: list[AdminProductQuestionOut] = []
    for pq, prod_name in rows:
        answers = pq.answers or []
        if unanswered_only and len(answers) > 0:
            continue
        results.append(
            AdminProductQuestionOut(
                id=pq.id,
                productId=pq.product_id,
                productName=prod_name,
                authorName=pq.author_name,
                question=pq.question,
                answers=answers,
                createdAt=pq.created_at,
            )
        )
    return results


@router.post("/questions/{question_id}/answer", response_model=AdminProductQuestionOut)
def admin_answer_question(
    question_id: str,
    payload: QuestionAnswerIn,
    staff: User = Depends(require_permission("reviews", "write")),
    db: Session = Depends(get_db),
) -> AdminProductQuestionOut:
    pq = db.get(ProductQuestion, question_id)
    if not pq:
        raise HTTPException(status_code=404, detail="Product question not found.")

    product = db.get(Product, pq.product_id)
    now = datetime.now(timezone.utc)
    answer_entry = {
        "id": f"ans-{uuid4().hex[:10]}",
        "authorName": staff.full_name,
        "authorRole": "staff",
        "body": sanitize_html(payload.body),
        "createdAt": now.isoformat(),
    }
    pq.answers = [*(pq.answers or []), answer_entry]

    log_audit_event(
        db,
        actor=staff,
        action="question.answer",
        resource_type="ProductQuestion",
        resource_id=pq.id,
        summary=f"Answered Q&A question on {product.name if product else pq.product_id}",
    )
    db.commit()
    db.refresh(pq)

    return AdminProductQuestionOut(
        id=pq.id,
        productId=pq.product_id,
        productName=product.name if product else pq.product_id,
        authorName=pq.author_name,
        question=pq.question,
        answers=pq.answers or [],
        createdAt=pq.created_at,
    )


@router.delete("/questions/{question_id}", response_model=MessageResponse)
def admin_delete_question(
    question_id: str,
    staff: User = Depends(require_permission("reviews", "write")),
    db: Session = Depends(get_db),
) -> MessageResponse:
    pq = db.get(ProductQuestion, question_id)
    if not pq:
        raise HTTPException(status_code=404, detail="Product question not found.")

    question_text = pq.question[:80]
    db.delete(pq)
    log_audit_event(
        db,
        actor=staff,
        action="question.delete",
        resource_type="ProductQuestion",
        resource_id=question_id,
        summary=f"Deleted Q&A question '{question_text}'",
    )
    db.commit()
    return MessageResponse(message="Product question deleted.")
