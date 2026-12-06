from __future__ import annotations

from datetime import datetime, timezone
import re
from typing import Any
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.ai.chattermate_client import (
    ChatterMateUnavailableError,
    chattermate_client,
    is_mock_mode,
)
from app.ai.gateway import (
    DEFAULT_AI_CONFIG,
    enforce_kill_switch_and_budget,
    load_ai_config,
    log_copilot_utility_usage,
    redact_pii_text,
    run_account_chat,
    run_admin_copilot_chat,
    run_storefront_chat,
)
from app.core.audit import log_audit_event
from app.core.config import settings
from app.core.database import get_db
from app.core.deps import (
    _extract_token,
    get_current_customer,
    get_current_staff,
    get_optional_customer,
    require_staff_roles,
)
from app.core.rate_limit import ai_rate_limit
from app.core.sanitize import sanitize_plain
from app.core.security import (
    STAFF_COOKIE_NAME,
    TokenValidationError,
    decode_staff_token,
)
from app.models.catalog import Product
from app.models.enums import (
    AiIntent,
    AiLogStatus,
    ProductStatus,
    ReviewStatus,
    TicketSenderType,
    TicketStatus,
)
from app.models.orders import Order
from app.models.returns import ReturnRequest
from app.models.support import Review, SupportTicket, TicketMessage
from app.models.system import (
    AiConversation,
    AiFeedback,
    AiMessage,
    AiPrompt,
    AiUsageLog,
    StoreSettings,
)
from app.models.users import User
from app.schemas.ai import (
    AiAdminOverviewOut,
    AiChatIn,
    AiChatResponseOut,
    AiConfigOut,
    AiConversationOut,
    AiFeedbackIn,
    AiFeedbackOut,
    AiHandoffIn,
    AiHandoffOut,
    AiPersistedMessageOut,
    AiPromptOut,
    AiStatusOut,
    AiUsageLogOut,
    CreatePromptVersionIn,
    GenerateProductCopyIn,
    GenerateProductCopyOut,
    RestorePromptVersionIn,
    SummarizeReviewsIn,
    SummarizeReviewsOut,
    TriageReturnOut,
    UpdateAiConfigIn,
)
from app.services.storefront_helpers import enum_str

AI_GUEST_COOKIE_NAME = "shopmate_ai_guest_sid"
AI_GUEST_HEADER_NAME = "X-AI-Session"

router = APIRouter(tags=["ChatterMate AI Gateway & Governance"])


def _resolve_ai_guest_sid(request: Request, response: Response | None = None) -> str:
    existing = (
        request.cookies.get(AI_GUEST_COOKIE_NAME)
        or request.headers.get(AI_GUEST_HEADER_NAME)
        or ""
    ).strip()
    if existing:
        return existing
    generated = f"ai-guest-{uuid4().hex[:14]}"
    if response is not None:
        response.set_cookie(
            key=AI_GUEST_COOKIE_NAME,
            value=generated,
            httponly=True,
            samesite="lax",
            secure=(settings.APP_ENV.lower() == "production"),
            path="/",
            max_age=7 * 86400,
        )
        response.headers[AI_GUEST_HEADER_NAME] = generated
    return generated


def _get_optional_staff(
    request: Request, db: Session = Depends(get_db)
) -> User | None:
    token = _extract_token(request, STAFF_COOKIE_NAME)
    if not token:
        return None
    try:
        claims = decode_staff_token(token)
    except TokenValidationError:
        return None
    staff = db.get(User, claims["sub"])
    if not staff or staff.user_type != "staff" or staff.status != "active":
        return None
    return staff


# ---------------------------------------------------------------------------
# Storefront & Shared Surface (/v1/ai)
# ---------------------------------------------------------------------------


@router.get("/v1/ai/status", response_model=AiStatusOut)
def get_ai_status(db: Session = Depends(get_db)) -> AiStatusOut:
    cfg = load_ai_config(db)
    return AiStatusOut(
        assistantEnabled=bool(cfg.get("assistantEnabled", True)),
        allowHumanHandoff=bool(cfg.get("allowHumanHandoff", True)),
        allowOrderLookup=bool(cfg.get("allowOrderLookup", True)),
        mode="mock" if is_mock_mode() else "live",
        modelName=str(cfg.get("modelName", "chattermate-flash-v1")),
        dailyTokenBudget=int(
            cfg.get("dailyTokenBudget", settings.AI_DAILY_TOKEN_BUDGET)
        ),
        maxToolCallsPerTurn=int(cfg.get("maxToolCallsPerTurn", 3)),
        piiRedactionEnabled=bool(cfg.get("piiRedactionEnabled", True)),
    )


@router.post(
    "/v1/ai/storefront/chat",
    response_model=AiChatResponseOut,
    dependencies=[Depends(ai_rate_limit)],
)
@router.post(
    "/v1/ai/chat",
    response_model=AiChatResponseOut,
    dependencies=[Depends(ai_rate_limit)],
)
def ai_storefront_chat(
    payload: AiChatIn,
    request: Request,
    response: Response,
    customer: User | None = Depends(get_optional_customer),
    db: Session = Depends(get_db),
) -> AiChatResponseOut:
    guest_sid = None if customer else _resolve_ai_guest_sid(request, response)
    return run_storefront_chat(
        db,
        request=request,
        message=payload.message,
        conversation_id=payload.conversation_id,
        customer=customer,
        guest_sid=guest_sid,
    )


@router.post(
    "/v1/ai/handoff",
    response_model=AiHandoffOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(ai_rate_limit)],
)
def ai_handoff_to_support(
    payload: AiHandoffIn,
    request: Request,
    customer: User | None = Depends(get_optional_customer),
    db: Session = Depends(get_db),
) -> AiHandoffOut:
    cfg = load_ai_config(db)
    if not bool(cfg.get("assistantEnabled", True)) or not bool(
        cfg.get("allowHumanHandoff", True)
    ):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="AI human support handoff is currently unavailable.",
        )

    eff_email = (
        customer.email
        if customer
        else (payload.customer_email or "").strip().lower()
    )
    if not eff_email or not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", eff_email):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A valid customer email is required to create a support handoff ticket.",
        )
    eff_name = (
        customer.full_name
        if customer
        else sanitize_plain(payload.customer_name or "Guest Shopper")
    )

    transcript_lines: list[str] = []
    if payload.conversation_id is not None:
        conv = db.scalar(
            select(AiConversation)
            .options(selectinload(AiConversation.messages))
            .where(AiConversation.id == payload.conversation_id)
        )
        guest_sid = request.cookies.get(AI_GUEST_COOKIE_NAME) or request.headers.get(
            AI_GUEST_HEADER_NAME
        )
        owned = conv is not None and (
            (customer is not None and conv.user_id == customer.id)
            or (
                customer is None
                and conv.user_id is None
                and guest_sid
                and conv.guest_session_id == guest_sid.strip()
            )
        )
        if owned and conv is not None:
            for msg in sorted(conv.messages, key=lambda m: m.created_at)[-12:]:
                speaker = "Customer" if msg.role == "user" else "ShopMate AI"
                transcript_lines.append(f"[{speaker}] {msg.content}")

    if payload.transcript.strip():
        transcript_lines.append(payload.transcript.strip())
    if payload.note.strip():
        transcript_lines.append(f"Customer Note: {payload.note.strip()}")

    full_body = "\n".join(transcript_lines).strip() or sanitize_plain(payload.subject)

    existing_nums = db.scalars(select(SupportTicket.ticket_number)).all()
    max_num = 3050
    for code in existing_nums:
        m = re.match(r"^SUP-(\d+)$", code.strip().upper())
        if m:
            max_num = max(max_num, int(m.group(1)))
    ticket_num = f"SUP-{max_num + 1}"

    now = datetime.now(timezone.utc)
    tkt_id = f"tkt-{uuid4().hex[:10]}"
    ticket = SupportTicket(
        id=tkt_id,
        ticket_number=ticket_num,
        customer_id=customer.id if customer else None,
        customer_name=eff_name,
        customer_email=eff_email,
        subject=sanitize_plain(payload.subject),
        category=payload.category,
        priority="high",
        status=TicketStatus.OPEN.value,
        order_number=payload.order_number.strip().upper()
        if payload.order_number
        else None,
        ai_handoff=True,
        created_at=now,
        updated_at=now,
    )
    ticket.messages = [
        TicketMessage(
            id=f"tm-{uuid4().hex[:10]}",
            ticket_id=tkt_id,
            sender_id=customer.id if customer else "guest",
            sender_name=eff_name,
            sender_type=TicketSenderType.CUSTOMER.value,
            body=full_body,
            is_internal_note=False,
            created_at=now,
        )
    ]
    db.add(ticket)
    db.add(
        AiUsageLog(
            id=f"ailog-{uuid4().hex[:12]}",
            timestamp=now,
            session_id=str(payload.conversation_id or tkt_id),
            surface="account" if customer else "storefront",
            user_id=customer.id if customer else None,
            user_type="customer" if customer else "guest",
            intent=AiIntent.HANDOFF.value,
            model=str(cfg.get("modelName", "chattermate-flash-v1")),
            tools_used=["create_support_ticket"],
            prompt_tokens=280,
            completion_tokens=120,
            latency_ms=195,
            estimated_cost_cents=1,
            handed_off=True,
            status=AiLogStatus.SUCCESS.value,
            query_preview=redact_pii_text(
                f"Handoff {ticket_num}: {payload.subject}"
            )[:230],
        )
    )
    db.commit()
    return AiHandoffOut(
        ticketId=tkt_id,
        ticketNumber=ticket_num,
        status=TicketStatus.OPEN.value,
    )


@router.post("/v1/ai/feedback", response_model=AiFeedbackOut, status_code=status.HTTP_201_CREATED)
def submit_ai_feedback(
    payload: AiFeedbackIn,
    request: Request,
    customer: User | None = Depends(get_optional_customer),
    staff: User | None = Depends(_get_optional_staff),
    db: Session = Depends(get_db),
) -> AiFeedbackOut:
    caller = customer or staff
    guest_sid = (
        request.cookies.get(AI_GUEST_COOKIE_NAME)
        or request.headers.get(AI_GUEST_HEADER_NAME)
        or ""
    ).strip()

    conv = db.get(AiConversation, payload.conversation_id)
    if conv is None:
        raise HTTPException(status_code=404, detail="Conversation not found.")

    if caller is not None:
        if conv.user_id != caller.id:
            raise HTTPException(status_code=404, detail="Conversation not found.")
    else:
        if conv.user_id is not None or not guest_sid or conv.guest_session_id != guest_sid:
            raise HTTPException(status_code=404, detail="Conversation not found.")

    msg = db.get(AiMessage, payload.message_id)
    if msg is None or msg.conversation_id != conv.id:
        raise HTTPException(status_code=404, detail="Message not found in conversation.")

    fb = AiFeedback(
        id=uuid4(),
        conversation_id=conv.id,
        message_id=msg.id,
        user_id=caller.id if caller else None,
        rating=payload.rating,
        comment=sanitize_plain(payload.comment) if payload.comment else None,
        created_at=datetime.now(timezone.utc),
    )
    db.add(fb)
    db.commit()
    return AiFeedbackOut(id=fb.id, rating=payload.rating)


@router.get("/v1/ai/conversations/{conversation_id}", response_model=AiConversationOut)
def get_ai_conversation(
    conversation_id: UUID,
    request: Request,
    customer: User | None = Depends(get_optional_customer),
    staff: User | None = Depends(_get_optional_staff),
    db: Session = Depends(get_db),
) -> AiConversationOut:
    caller = customer or staff
    guest_sid = (
        request.cookies.get(AI_GUEST_COOKIE_NAME)
        or request.headers.get(AI_GUEST_HEADER_NAME)
        or ""
    ).strip()

    conv = db.scalar(
        select(AiConversation)
        .options(selectinload(AiConversation.messages))
        .where(AiConversation.id == conversation_id)
    )
    if conv is None:
        raise HTTPException(status_code=404, detail="Conversation not found.")

    if caller is not None:
        if conv.user_id != caller.id:
            raise HTTPException(status_code=404, detail="Conversation not found.")
    else:
        if conv.user_id is not None or not guest_sid or conv.guest_session_id != guest_sid:
            raise HTTPException(status_code=404, detail="Conversation not found.")

    sorted_msgs = sorted(conv.messages, key=lambda m: m.created_at)
    return AiConversationOut(
        id=conv.id,
        surface=conv.surface,  # type: ignore[arg-type]
        title=conv.title,
        messages=[
            AiPersistedMessageOut(
                id=m.id,
                role=m.role,  # type: ignore[arg-type]
                content=m.content,
                metadata=m.metadata_json or {},
                createdAt=m.created_at,
            )
            for m in sorted_msgs
        ],
        createdAt=conv.created_at,
        updatedAt=conv.updated_at,
    )


# ---------------------------------------------------------------------------
# Customer Portal Support Agent (/v1/ai/account)
# ---------------------------------------------------------------------------


@router.post(
    "/v1/ai/account/chat",
    response_model=AiChatResponseOut,
    dependencies=[Depends(ai_rate_limit)],
)
def ai_account_chat(
    payload: AiChatIn,
    customer: User = Depends(get_current_customer),
    db: Session = Depends(get_db),
) -> AiChatResponseOut:
    return run_account_chat(
        db,
        message=payload.message,
        conversation_id=payload.conversation_id,
        customer=customer,
    )


# ---------------------------------------------------------------------------
# Admin Ops Copilot (/v1/ai/admin)
# ---------------------------------------------------------------------------


@router.post(
    "/v1/ai/admin/chat",
    response_model=AiChatResponseOut,
    dependencies=[Depends(ai_rate_limit)],
)
def ai_admin_chat(
    payload: AiChatIn,
    staff: User = Depends(get_current_staff),
    db: Session = Depends(get_db),
) -> AiChatResponseOut:
    return run_admin_copilot_chat(
        db,
        message=payload.message,
        conversation_id=payload.conversation_id,
        staff=staff,
    )


@router.post(
    "/v1/ai/admin/generate/product-copy",
    response_model=GenerateProductCopyOut,
    dependencies=[Depends(ai_rate_limit)],
)
def ai_generate_product_copy(
    payload: GenerateProductCopyIn,
    staff: User = Depends(require_staff_roles("catalog", "store_manager", "super_admin")),
    db: Session = Depends(get_db),
) -> GenerateProductCopyOut:
    cfg = load_ai_config(db)
    enforce_kill_switch_and_budget(db, cfg)

    prod_name = (payload.name or "").strip()
    cat_name = (payload.category or "Essentials").strip()
    specs = dict(payload.specs)
    if payload.product_id:
        prod = db.scalar(
            select(Product)
            .options(selectinload(Product.category))
            .where(Product.id == payload.product_id)
        )
        if not prod:
            raise HTTPException(status_code=404, detail="Product not found.")
        prod_name = prod_name or prod.name
        if prod.category:
            cat_name = prod.category.name
        specs = {**(prod.specs or {}), **specs}

    if not prod_name:
        raise HTTPException(
            status_code=400, detail="Provide productId or product name."
        )

    specs_str = ", ".join(f"{k}: {v}" for k, v in list(specs.items())[:5])
    short_desc = f"{prod_name} crafted for everyday {cat_name.lower()} performance."
    grounded_desc = (
        f"<p>Meet the <strong>{sanitize_plain(prod_name)}</strong>, engineered for "
        f"dependable {sanitize_plain(cat_name).lower()} workflows"
        + (f" featuring {sanitize_plain(specs_str)}." if specs_str else ".")
        + " Ships quickly from verified US fulfillment hubs with transparent ShopMate pricing.</p>"
    )

    try:
        completion = chattermate_client.complete(
            messages=[
                {
                    "role": "user",
                    "content": f"Write {payload.tone} copy for {prod_name} ({cat_name}). Specs: {specs_str}",
                }
            ],
            grounded_reply=grounded_desc,
            system_prompt="Generate factual ecommerce copy strictly grounded in provided specs.",
        )
    except ChatterMateUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    log_copilot_utility_usage(
        db,
        staff=staff,
        intent=AiIntent.PRODUCT_SEARCH.value,
        tool_name="generate_product_copy",
        req_tokens=int(completion["request_tokens"]),
        resp_tokens=int(completion["response_tokens"]),
        latency_ms=int(completion["latency_ms"]),
        preview=f"Generate copy for {prod_name}",
    )

    tags = [
        slug_part
        for slug_part in re.sub(r"[^a-z0-9\s]", " ", f"{prod_name} {cat_name}".lower()).split()
        if len(slug_part) >= 3
    ][:5]
    return GenerateProductCopyOut(
        title=prod_name,
        shortDesc=short_desc,
        description=str(completion["text"]),
        seoTitle=f"{prod_name} | ShopMate {cat_name}",
        seoDescription=short_desc[:155],
        tags=tags,
        mode="mock" if completion["mode"] == "mock" else "live",
    )


@router.post(
    "/v1/ai/admin/summarize/reviews",
    response_model=SummarizeReviewsOut,
    dependencies=[Depends(ai_rate_limit)],
)
def ai_summarize_reviews(
    payload: SummarizeReviewsIn,
    staff: User = Depends(
        require_staff_roles("catalog", "support", "store_manager", "super_admin", "analyst")
    ),
    db: Session = Depends(get_db),
) -> SummarizeReviewsOut:
    cfg = load_ai_config(db)
    enforce_kill_switch_and_budget(db, cfg)

    prod = db.get(Product, payload.product_id)
    if not prod:
        raise HTTPException(status_code=404, detail="Product not found.")

    approved = db.scalars(
        select(Review)
        .where(
            Review.product_id == prod.id,
            Review.status == ReviewStatus.APPROVED.value,
        )
        .order_by(Review.created_at.desc())
    ).all()

    cnt = len(approved)
    avg = round(sum(r.rating for r in approved) / cnt, 2) if cnt else 0.0
    highlights = [r.title for r in approved if r.rating >= 4][:3]
    concerns = [r.title for r in approved if r.rating <= 3][:3]
    grounded_summary = (
        f"Across {cnt} approved review(s) (avg {avg}/5.0) for {prod.name}, customers praise quality and build reliability."
        if cnt > 0
        else f"No approved reviews yet for {prod.name}."
    )

    try:
        completion = chattermate_client.complete(
            messages=[
                {
                    "role": "user",
                    "content": f"Summarize {cnt} approved reviews for {prod.name} (avg {avg}).",
                }
            ],
            grounded_reply=grounded_summary,
            system_prompt="Summarize approved product reviews concisely without PII.",
        )
    except ChatterMateUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    log_copilot_utility_usage(
        db,
        staff=staff,
        intent=AiIntent.PRODUCT_SEARCH.value,
        tool_name="summarize_reviews",
        req_tokens=int(completion["request_tokens"]),
        resp_tokens=int(completion["response_tokens"]),
        latency_ms=int(completion["latency_ms"]),
        preview=f"Summarize reviews for {prod.name}",
    )

    return SummarizeReviewsOut(
        productId=prod.id,
        productName=prod.name,
        approvedReviewCount=cnt,
        averageRating=avg,
        summary=str(completion["text"]),
        highlights=highlights,
        concerns=concerns,
        mode="mock" if completion["mode"] == "mock" else "live",
    )


@router.post(
    "/v1/ai/admin/triage/return/{rma_number}",
    response_model=TriageReturnOut,
    dependencies=[Depends(ai_rate_limit)],
)
def ai_triage_return(
    rma_number: str,
    staff: User = Depends(
        require_staff_roles("support", "fulfillment", "store_manager", "super_admin")
    ),
    db: Session = Depends(get_db),
) -> TriageReturnOut:
    cfg = load_ai_config(db)
    enforce_kill_switch_and_budget(db, cfg)

    ret = db.scalar(
        select(ReturnRequest).where(
            func.upper(ReturnRequest.rma_number) == rma_number.strip().upper()
        )
    )
    if not ret:
        raise HTTPException(status_code=404, detail="Return request not found.")

    order = db.get(Order, ret.order_id)
    singleton = db.get(StoreSettings, "default")
    window_days = int(
        ((singleton.config or {}).get("checkout", {}) if singleton else {}).get(
            "returnWindowDays", 30
        )
    )
    days_elapsed = (ret.created_at - order.created_at).days if order else 0
    in_window = days_elapsed <= window_days

    if not in_window:
        outcome = "reject_out_of_window"
        grounded = f"{ret.rma_number} was submitted {days_elapsed} days after order placement, exceeding the {window_days}-day policy."
    elif (ret.preferred_resolution or "refund") == "exchange":
        outcome = "approve_exchange"
        grounded = f"{ret.rma_number} is within the {window_days}-day window ({days_elapsed}d) and requests an exchange."
    elif enum_str(ret.status) in {"received", "inspected"}:
        outcome = "request_inspection"
        grounded = f"{ret.rma_number} is at warehouse stage ({enum_str(ret.status)}); verify resellable seal before issuing refund."
    else:
        outcome = "approve_refund"
        grounded = f"{ret.rma_number} qualifies under the {window_days}-day policy ({days_elapsed}d elapsed); approve and issue prepaid return label."

    try:
        completion = chattermate_client.complete(
            messages=[
                {
                    "role": "user",
                    "content": f"Triage return {ret.rma_number} (status={enum_str(ret.status)}, days={days_elapsed}).",
                }
            ],
            grounded_reply=grounded,
            system_prompt="Provide policy-grounded RMA triage without customer PII.",
        )
    except ChatterMateUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    log_copilot_utility_usage(
        db,
        staff=staff,
        intent=AiIntent.RETURN_HELP.value,
        tool_name="triage_return",
        req_tokens=int(completion["request_tokens"]),
        resp_tokens=int(completion["response_tokens"]),
        latency_ms=int(completion["latency_ms"]),
        preview=f"Triage {ret.rma_number}",
    )

    return TriageReturnOut(
        rmaNumber=ret.rma_number,
        orderNumber=ret.order_number,
        currentStatus=enum_str(ret.status),
        eligibleWithinWindow=in_window,
        recommendedOutcome=outcome,  # type: ignore[arg-type]
        rationale=str(completion["text"]),
        suggestedNote=f"Policy check ({days_elapsed}/{window_days}d): {outcome.replace('_', ' ')}",
        mode="mock" if completion["mode"] == "mock" else "live",
    )


# ---------------------------------------------------------------------------
# Admin AI Governance (/v1/admin/ai)
# ---------------------------------------------------------------------------


def _bump_version(ver: str) -> str:
    m = re.match(r"^v?(\d+)\.(\d+)$", ver.strip())
    if not m:
        return "v1.1"
    major, minor = int(m.group(1)), int(m.group(2))
    if minor >= 9:
        return f"v{major + 1}.0"
    return f"v{major}.{minor + 1}"


def _serialize_prompt(p: AiPrompt) -> AiPromptOut:
    return AiPromptOut(
        id=p.id,
        name=p.name,
        description=p.description,
        version=p.version,
        systemPrompt=p.system_prompt,
        temperature=p.temperature,
        maxTokens=p.max_tokens,
        updatedBy=p.updated_by,
        updatedAt=p.updated_at,
        history=p.version_history or [],
    )


@router.get("/v1/admin/ai/overview", response_model=AiAdminOverviewOut)
@router.get("/v1/admin/ai/usage", response_model=AiAdminOverviewOut)
def admin_get_ai_overview(
    q: str | None = Query(default=None),
    intent: str | None = Query(default=None),
    status_filter: str | None = Query(default=None, alias="status"),
    surface: str | None = Query(default=None),
    staff: User = Depends(
        require_staff_roles("super_admin", "store_manager", "analyst")
    ),
    db: Session = Depends(get_db),
) -> AiAdminOverviewOut:
    cfg = load_ai_config(db)
    all_logs = db.scalars(
        select(AiUsageLog).order_by(AiUsageLog.timestamp.desc())
    ).all()

    filtered = list(all_logs)
    if intent and intent != "all":
        filtered = [l for l in filtered if enum_str(l.intent) == intent]
    if status_filter and status_filter != "all":
        filtered = [l for l in filtered if enum_str(l.status) == status_filter]
    if surface and surface != "all":
        filtered = [l for l in filtered if l.surface == surface]
    if q and q.strip():
        ql = q.strip().lower()
        filtered = [
            l
            for l in filtered
            if ql in l.query_preview.lower()
            or ql in l.session_id.lower()
            or any(ql in t.lower() for t in (l.tools_used or []))
        ]

    total_interactions = len(all_logs)
    tokens_consumed = sum(l.prompt_tokens + l.completion_tokens for l in all_logs)
    avg_latency = (
        round(sum(l.latency_ms for l in all_logs) / total_interactions)
        if total_interactions
        else 0
    )
    est_cost = sum(l.estimated_cost_cents for l in all_logs)
    handoffs = sum(1 for l in all_logs if l.handed_off)
    blocked = sum(
        1 for l in all_logs if enum_str(l.status) == AiLogStatus.BLOCKED_GUARDRAIL.value
    )

    by_surface: dict[str, dict[str, Any]] = {}
    by_day: dict[str, dict[str, Any]] = {}
    for l in all_logs:
        s_bucket = by_surface.setdefault(
            l.surface, {"surface": l.surface, "requests": 0, "tokens": 0, "costCents": 0}
        )
        s_bucket["requests"] += 1
        s_bucket["tokens"] += l.prompt_tokens + l.completion_tokens
        s_bucket["costCents"] += l.estimated_cost_cents

        day_key = l.timestamp.astimezone(timezone.utc).strftime("%Y-%m-%d")
        d_bucket = by_day.setdefault(
            day_key, {"day": day_key, "requests": 0, "tokens": 0}
        )
        d_bucket["requests"] += 1
        d_bucket["tokens"] += l.prompt_tokens + l.completion_tokens

    mask_queries = enum_str(staff.staff_role) == "analyst"
    usage_outs = [
        AiUsageLogOut(
            id=l.id,
            timestamp=l.timestamp,
            sessionId=l.session_id,
            surface=l.surface,
            userType=l.user_type,
            intent=enum_str(l.intent),
            model=l.model,
            toolsUsed=l.tools_used or [],
            promptTokens=l.prompt_tokens,
            completionTokens=l.completion_tokens,
            latencyMs=l.latency_ms,
            estimatedCostCents=l.estimated_cost_cents,
            handedOff=l.handed_off,
            status=enum_str(l.status),
            queryPreview=redact_pii_text(l.query_preview, mask_orders=True)
            if mask_queries
            else l.query_preview,
        )
        for l in filtered[:100]
    ]

    return AiAdminOverviewOut(
        kpis={
            "totalInteractions": total_interactions,
            "tokensConsumed": tokens_consumed,
            "dailyTokenBudget": int(
                cfg.get("dailyTokenBudget", settings.AI_DAILY_TOKEN_BUDGET)
            ),
            "avgLatencyMs": avg_latency,
            "estimatedCostCents": est_cost,
            "handoffRate": round((handoffs / total_interactions) * 100, 1)
            if total_interactions
            else 0.0,
            "blockedCount": blocked,
        },
        surfaceBreakdown=list(by_surface.values()),
        dailyTrend=sorted(by_day.values(), key=lambda x: x["day"]),
        config=AiConfigOut(
            assistantEnabled=bool(cfg.get("assistantEnabled", True)),
            modelName=str(cfg.get("modelName", "chattermate-flash-v1")),
            dailyTokenBudget=int(
                cfg.get("dailyTokenBudget", settings.AI_DAILY_TOKEN_BUDGET)
            ),
            maxToolCallsPerTurn=int(cfg.get("maxToolCallsPerTurn", 3)),
            piiRedactionEnabled=bool(cfg.get("piiRedactionEnabled", True)),
            allowOrderLookup=bool(cfg.get("allowOrderLookup", True)),
            allowHumanHandoff=bool(cfg.get("allowHumanHandoff", True)),
            mode="mock" if is_mock_mode() else "live",
        ),
        usageLogs=usage_outs,
    )


@router.get("/v1/admin/ai/prompts", response_model=list[AiPromptOut])
def admin_list_ai_prompts(
    _staff: User = Depends(
        require_staff_roles("super_admin", "store_manager", "analyst")
    ),
    db: Session = Depends(get_db),
) -> list[AiPromptOut]:
    prompts = db.scalars(select(AiPrompt).order_by(AiPrompt.id.asc())).all()
    return [_serialize_prompt(p) for p in prompts]


@router.post("/v1/admin/ai/prompts/{prompt_id}/versions", response_model=AiPromptOut)
def admin_create_prompt_version(
    prompt_id: str,
    payload: CreatePromptVersionIn,
    request: Request,
    staff: User = Depends(require_staff_roles("super_admin")),
    db: Session = Depends(get_db),
) -> AiPromptOut:
    prompt = db.get(AiPrompt, prompt_id)
    if not prompt:
        raise HTTPException(status_code=404, detail="AI prompt template not found.")

    before_snap = {
        "version": prompt.version,
        "temperature": prompt.temperature,
        "maxTokens": prompt.max_tokens,
        "systemPrompt": prompt.system_prompt,
    }
    now = datetime.now(timezone.utc)
    archived = {
        "version": prompt.version,
        "systemPrompt": prompt.system_prompt,
        "temperature": prompt.temperature,
        "maxTokens": prompt.max_tokens,
        "updatedAt": prompt.updated_at.isoformat(),
        "updatedBy": prompt.updated_by,
        "note": (payload.note or "Archived prior prompt version").strip(),
    }

    prompt.version = _bump_version(prompt.version)
    prompt.system_prompt = payload.system_prompt.strip()
    prompt.temperature = round(payload.temperature, 2)
    prompt.max_tokens = payload.max_tokens
    prompt.updated_by = staff.full_name
    prompt.updated_at = now
    prompt.version_history = [archived, *(prompt.version_history or [])][:12]

    log_audit_event(
        db,
        actor=staff,
        action="ai.prompt.version_create",
        resource_type="Settings",
        resource_id=prompt.id,
        summary=f"Saved AI prompt '{prompt.name}' version {prompt.version}",
        before=before_snap,
        after={
            "version": prompt.version,
            "temperature": prompt.temperature,
            "maxTokens": prompt.max_tokens,
            "systemPrompt": prompt.system_prompt,
        },
        request=request,
    )
    db.commit()
    db.refresh(prompt)
    return _serialize_prompt(prompt)


@router.post("/v1/admin/ai/prompts/{prompt_id}/restore", response_model=AiPromptOut)
def admin_restore_prompt_version(
    prompt_id: str,
    payload: RestorePromptVersionIn,
    request: Request,
    staff: User = Depends(require_staff_roles("super_admin")),
    db: Session = Depends(get_db),
) -> AiPromptOut:
    prompt = db.get(AiPrompt, prompt_id)
    if not prompt:
        raise HTTPException(status_code=404, detail="AI prompt template not found.")

    target = next(
        (h for h in (prompt.version_history or []) if h.get("version") == payload.version),
        None,
    )
    if target is None:
        raise HTTPException(
            status_code=404, detail=f"Version '{payload.version}' not found."
        )

    before_snap = {
        "version": prompt.version,
        "temperature": prompt.temperature,
        "maxTokens": prompt.max_tokens,
        "systemPrompt": prompt.system_prompt,
    }
    now = datetime.now(timezone.utc)
    archived = {
        "version": prompt.version,
        "systemPrompt": prompt.system_prompt,
        "temperature": prompt.temperature,
        "maxTokens": prompt.max_tokens,
        "updatedAt": prompt.updated_at.isoformat(),
        "updatedBy": prompt.updated_by,
        "note": f"Replaced by restore of {payload.version}",
    }

    prompt.version = _bump_version(prompt.version)
    prompt.system_prompt = str(target.get("systemPrompt", prompt.system_prompt))
    prompt.temperature = float(target.get("temperature", prompt.temperature))
    prompt.max_tokens = int(target.get("maxTokens", prompt.max_tokens))
    prompt.updated_by = staff.full_name
    prompt.updated_at = now
    prompt.version_history = [archived, *(prompt.version_history or [])][:12]

    log_audit_event(
        db,
        actor=staff,
        action="ai.prompt.restore",
        resource_type="Settings",
        resource_id=prompt.id,
        summary=f"Restored AI prompt '{prompt.name}' from {payload.version} -> {prompt.version}",
        before=before_snap,
        after={
            "version": prompt.version,
            "temperature": prompt.temperature,
            "maxTokens": prompt.max_tokens,
            "systemPrompt": prompt.system_prompt,
        },
        request=request,
    )
    db.commit()
    db.refresh(prompt)
    return _serialize_prompt(prompt)


@router.patch("/v1/admin/ai/config", response_model=AiConfigOut)
def admin_update_ai_config(
    payload: UpdateAiConfigIn,
    request: Request,
    staff: User = Depends(require_staff_roles("super_admin")),
    db: Session = Depends(get_db),
) -> AiConfigOut:
    singleton = db.get(StoreSettings, "default")
    if singleton is None:
        singleton = StoreSettings(id="default", config={"ai": dict(DEFAULT_AI_CONFIG)})
        db.add(singleton)
        db.flush()

    full_cfg = dict(singleton.config or {})
    before_ai = {**DEFAULT_AI_CONFIG, **full_cfg.get("ai", {})}
    next_ai = dict(before_ai)

    if payload.assistant_enabled is not None:
        next_ai["assistantEnabled"] = payload.assistant_enabled
    if payload.model_name is not None:
        next_ai["modelName"] = payload.model_name.strip() or before_ai["modelName"]
    if payload.daily_token_budget is not None:
        next_ai["dailyTokenBudget"] = payload.daily_token_budget
    if payload.max_tool_calls_per_turn is not None:
        next_ai["maxToolCallsPerTurn"] = payload.max_tool_calls_per_turn
    if payload.pii_redaction_enabled is not None:
        next_ai["piiRedactionEnabled"] = payload.pii_redaction_enabled
    if payload.allow_order_lookup is not None:
        next_ai["allowOrderLookup"] = payload.allow_order_lookup
    if payload.allow_human_handoff is not None:
        next_ai["allowHumanHandoff"] = payload.allow_human_handoff

    full_cfg["ai"] = next_ai
    singleton.config = full_cfg
    singleton.updated_at = datetime.now(timezone.utc)

    log_audit_event(
        db,
        actor=staff,
        action="ai.config.update",
        resource_type="Settings",
        resource_id="default",
        summary="Updated AI assistant configuration & guardrails",
        before=before_ai,
        after=next_ai,
        request=request,
    )
    db.commit()
    return AiConfigOut(
        **next_ai,
        mode="mock" if is_mock_mode() else "live",
    )
