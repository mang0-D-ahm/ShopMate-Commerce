from __future__ import annotations

from datetime import datetime, timezone
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.core.audit import log_audit_event
from app.core.database import get_db
from app.core.deps import require_permission, require_staff_roles
from app.core.rbac import mask_pii_for_role
from app.core.sanitize import sanitize_html
from app.models.enums import (
    TicketSenderType,
    TicketStatus,
    UserStatus,
    UserType,
)
from app.models.support import SupportTicket, TicketMessage
from app.models.users import User
from app.schemas.admin_governance import (
    AdminTicketDetailOut,
    AdminTicketMessageIn,
    AdminTicketMessageOut,
    AdminTicketSummaryOut,
    AdminTicketUpdateIn,
)
from app.services.storefront_helpers import enum_str

router = APIRouter(prefix="/v1/admin/tickets", tags=["Admin — Support Inbox"])


def _load_ticket(db: Session, ticket_id: str) -> SupportTicket | None:
    norm = ticket_id.strip().upper()
    return db.scalar(
        select(SupportTicket)
        .options(selectinload(SupportTicket.messages))
        .where(
            or_(
                SupportTicket.id == ticket_id,
                func.upper(SupportTicket.ticket_number) == norm,
            )
        )
    )


def _to_admin_ticket_detail(
    ticket: SupportTicket, role: object
) -> dict[str, object]:
    sorted_msgs = sorted(ticket.messages, key=lambda m: m.created_at)
    detail = AdminTicketDetailOut(
        id=ticket.id,
        ticketNumber=ticket.ticket_number,
        customerId=ticket.customer_id,
        customerName=ticket.customer_name,
        customerEmail=ticket.customer_email,
        subject=ticket.subject,
        category=enum_str(ticket.category),
        priority=enum_str(ticket.priority),
        status=enum_str(ticket.status),
        assignedStaffId=ticket.assigned_staff_id,
        assignedStaffName=ticket.assigned_staff_name,
        orderNumber=ticket.order_number,
        rmaNumber=ticket.rma_number,
        aiHandoff=ticket.ai_handoff,
        messageCount=len(sorted_msgs),
        createdAt=ticket.created_at,
        updatedAt=ticket.updated_at,
        messages=[
            AdminTicketMessageOut(
                id=m.id,
                senderId=m.sender_id,
                senderName=m.sender_name,
                senderType=enum_str(m.sender_type),
                body=m.body,
                isInternalNote=m.is_internal_note,
                createdAt=m.created_at,
            )
            for m in sorted_msgs
        ],
    ).model_dump(by_alias=True)
    return mask_pii_for_role(enum_str(role), detail)


@router.get("")
def admin_list_tickets(
    q: str | None = Query(default=None),
    status_filter: str | None = Query(default=None, alias="status"),
    ai_handoff: bool | None = Query(default=None),
    assigned_staff_id: str | None = Query(default=None),
    staff: User = Depends(
        require_staff_roles("super_admin", "store_manager", "support", "analyst")
    ),
    db: Session = Depends(get_db),
) -> list[dict[str, object]]:
    stmt = select(SupportTicket).options(selectinload(SupportTicket.messages))
    if status_filter and status_filter != "all":
        stmt = stmt.where(SupportTicket.status == status_filter)
    if ai_handoff is not None:
        stmt = stmt.where(SupportTicket.ai_handoff.is_(ai_handoff))
    if assigned_staff_id and assigned_staff_id != "all":
        stmt = stmt.where(SupportTicket.assigned_staff_id == assigned_staff_id)
    if q and q.strip():
        pat = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                SupportTicket.ticket_number.ilike(pat),
                SupportTicket.subject.ilike(pat),
                SupportTicket.customer_name.ilike(pat),
                SupportTicket.customer_email.ilike(pat),
                SupportTicket.order_number.ilike(pat),
                SupportTicket.rma_number.ilike(pat),
            )
        )

    tickets = db.scalars(stmt.order_by(SupportTicket.updated_at.desc())).all()
    role_val = enum_str(staff.staff_role)
    results: list[dict[str, object]] = []
    for t in tickets:
        summary = AdminTicketSummaryOut(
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
        ).model_dump(by_alias=True)
        results.append(mask_pii_for_role(role_val, summary))
    return results


@router.get("/{ticket_id}")
def admin_get_ticket_detail(
    ticket_id: str,
    staff: User = Depends(
        require_staff_roles("super_admin", "store_manager", "support", "analyst")
    ),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    ticket = _load_ticket(db, ticket_id)
    if not ticket:
        raise HTTPException(status_code=404, detail="Support ticket not found.")
    return _to_admin_ticket_detail(ticket, staff.staff_role)


@router.patch("/{ticket_id}")
def admin_update_ticket(
    ticket_id: str,
    payload: AdminTicketUpdateIn,
    staff: User = Depends(require_permission("support", "write")),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    ticket = _load_ticket(db, ticket_id)
    if not ticket:
        raise HTTPException(status_code=404, detail="Support ticket not found.")

    changes: list[str] = []
    if payload.status is not None:
        prev_status = enum_str(ticket.status)
        ticket.status = payload.status
        changes.append(f"status {prev_status} -> {payload.status}")

    if payload.assigned_staff_id is not None:
        if payload.assigned_staff_id == "":
            ticket.assigned_staff_id = None
            ticket.assigned_staff_name = None
            changes.append("unassigned")
        else:
            assignee = db.get(User, payload.assigned_staff_id)
            if (
                not assignee
                or enum_str(assignee.user_type) != UserType.STAFF.value
                or enum_str(assignee.status) != UserStatus.ACTIVE.value
            ):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Assigned user must be an active staff account.",
                )
            ticket.assigned_staff_id = assignee.id
            ticket.assigned_staff_name = assignee.full_name
            changes.append(f"assigned to {assignee.full_name}")

    ticket.updated_at = datetime.now(timezone.utc)
    log_audit_event(
        db,
        actor=staff,
        action="ticket.update",
        resource_type="SupportTicket",
        resource_id=ticket.ticket_number,
        summary=f"Updated ticket {ticket.ticket_number}: {', '.join(changes) or 'no changes'}",
    )
    db.commit()
    db.refresh(ticket)
    return _to_admin_ticket_detail(ticket, staff.staff_role)


@router.post("/{ticket_id}/messages")
def admin_post_ticket_message(
    ticket_id: str,
    payload: AdminTicketMessageIn,
    staff: User = Depends(require_permission("support", "write")),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    ticket = _load_ticket(db, ticket_id)
    if not ticket:
        raise HTTPException(status_code=404, detail="Support ticket not found.")

    curr_status = enum_str(ticket.status)
    if curr_status == TicketStatus.CLOSED.value and not payload.is_internal_note:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Closed tickets must be reopened before posting customer replies.",
        )

    now = datetime.now(timezone.utc)
    db.add(
        TicketMessage(
            id=f"tm-{uuid4().hex[:10]}",
            ticket_id=ticket.id,
            sender_id=staff.id,
            sender_name=staff.full_name,
            sender_type=TicketSenderType.STAFF.value,
            body=sanitize_html(payload.body),
            is_internal_note=payload.is_internal_note,
            created_at=now,
        )
    )

    if not payload.is_internal_note and curr_status == TicketStatus.OPEN.value:
        ticket.status = TicketStatus.PENDING_CUSTOMER.value

    ticket.updated_at = now
    log_audit_event(
        db,
        actor=staff,
        action="ticket.internal_note" if payload.is_internal_note else "ticket.reply",
        resource_type="SupportTicket",
        resource_id=ticket.ticket_number,
        summary=(
            f"Added internal staff note on {ticket.ticket_number}"
            if payload.is_internal_note
            else f"Sent customer reply on {ticket.ticket_number}"
        ),
    )
    db.commit()
    db.refresh(ticket)
    return _to_admin_ticket_detail(ticket, staff.staff_role)
