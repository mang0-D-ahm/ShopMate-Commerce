from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timedelta, timezone
import re
import threading
from typing import Any
from uuid import UUID, uuid4

from fastapi import HTTPException, Request, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.ai.chattermate_client import (
    ChatterMateUnavailableError,
    chattermate_client,
    is_mock_mode,
)
from app.core.commerce_rules import can_customer_cancel_order
from app.core.config import settings
from app.models.catalog import Brand, Category, Product, ProductVariant
from app.models.content import CmsPage, Faq
from app.models.enums import (
    AiIntent,
    AiLogStatus,
    OrderStatus,
    ProductStatus,
    ReviewStatus,
    TicketStatus,
)
from app.models.inventory import InventoryLevel, Warehouse
from app.models.orders import Order, Shipment
from app.models.returns import ReturnRequest
from app.models.support import Review, SupportTicket
from app.models.system import (
    AiConversation,
    AiMessage,
    AiPrompt,
    AiUsageLog,
    StoreSettings,
)
from app.models.users import User
from app.schemas.ai import (
    AiChatResponseOut,
    AiOrderSnapshotOut,
    AiPolicyLinkOut,
    AiProductCardOut,
    AiProposedActionOut,
    AiToolExecutionOut,
)
from app.services.storefront_helpers import (
    enum_str,
    get_variant_available_stock_map,
    resolve_product_primary_image,
)

DEFAULT_AI_CONFIG: dict[str, Any] = {
    "assistantEnabled": True,
    "modelName": "chattermate-flash-v1",
    "dailyTokenBudget": settings.AI_DAILY_TOKEN_BUDGET,
    "maxToolCallsPerTurn": 3,
    "piiRedactionEnabled": True,
    "allowOrderLookup": True,
    "allowHumanHandoff": True,
}

_STOP_WORDS = {
    "a", "an", "and", "are", "can", "do", "for", "from", "get", "have",
    "help", "how", "i", "in", "is", "it", "me", "my", "of", "on", "or",
    "please", "show", "some", "tell", "that", "the", "this", "to", "under",
    "below", "less", "than", "what", "where", "which", "with", "you", "your",
}

_SYNONYMS: dict[str, list[str]] = {
    "headphone": ["audio", "headphones", "earbuds", "anc", "wireless"],
    "headphones": ["audio", "headphone", "earbuds", "anc", "wireless"],
    "audio": ["headphones", "speaker", "dac", "amp"],
    "bag": ["backpack", "carry", "tote", "sling", "pack"],
    "backpack": ["backpack", "pack", "carry", "transit", "travel"],
    "coffee": ["kettle", "grinder", "brewer", "mug", "pour-over", "espresso"],
    "desk": ["keyboard", "lamp", "mat", "stand", "monitor", "workspace"],
    "keyboard": ["keyboard", "mechanical", "switches", "desk"],
    "lamp": ["lamp", "lighting", "circadian"],
}

_guest_lock = threading.Lock()
_guest_daily_counts: dict[str, int] = defaultdict(int)


def reset_guest_ai_counters() -> None:
    with _guest_lock:
        _guest_daily_counts.clear()


def check_and_increment_guest_daily_cap(
    request: Request, guest_sid: str | None
) -> None:
    day_key = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    ip = (
        request.headers.get("X-Forwarded-For", "").split(",")[0].strip()
        or (request.client.host if request.client else "unknown")
    )
    bucket_key = f"{day_key}:ip:{ip}"
    with _guest_lock:
        if _guest_daily_counts[bucket_key] >= settings.AI_GUEST_DAILY_MSGS:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=(
                    f"Guest daily AI limit ({settings.AI_GUEST_DAILY_MSGS} messages/day) "
                    "reached. Sign in or open a support ticket for continued help."
                ),
                headers={"Retry-After": "3600"},
            )
        _guest_daily_counts[bucket_key] += 1


def load_ai_config(db: Session) -> dict[str, Any]:
    singleton = db.get(StoreSettings, "default")
    raw = (singleton.config or {}).get("ai", {}) if singleton else {}
    return {
        **DEFAULT_AI_CONFIG,
        **raw,
    }


def redact_pii_text(text: str, *, mask_orders: bool = False) -> str:
    collapsed = re.sub(r"\s+", " ", text).strip()
    masked = re.sub(
        r"([a-zA-Z0-9._%+-])[a-zA-Z0-9._%+-]*@([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})",
        r"\1***@\2",
        collapsed,
    )
    masked = re.sub(
        r"\b\d{4}[-\s]?\d{4}[-\s]?\d{4}[-\s]?\d{1,4}\b",
        "****-****-****-XXXX",
        masked,
    )
    masked = re.sub(
        r"(\+?\d[\d\s\-().]{8,}\d)",
        "(***) ***-****",
        masked,
    )
    if mask_orders:
        masked = re.sub(r"\bSM-\d{4,8}\b", "SM-******", masked, flags=re.IGNORECASE)
    return masked


def format_money_cents(cents: int) -> str:
    return f"${cents / 100:,.2f}"


def enforce_kill_switch_and_budget(db: Session, ai_cfg: dict[str, Any]) -> None:
    if not bool(ai_cfg.get("assistantEnabled", True)):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="AI assistant is currently paused by store administrators.",
        )

    day_start = datetime.now(timezone.utc).replace(
        hour=0, minute=0, second=0, microsecond=0
    )
    tokens_today = int(
        db.scalar(
            select(
                func.coalesce(
                    func.sum(AiUsageLog.prompt_tokens + AiUsageLog.completion_tokens),
                    0,
                )
            ).where(AiUsageLog.timestamp >= day_start)
        )
        or 0
    )
    budget = int(ai_cfg.get("dailyTokenBudget", settings.AI_DAILY_TOKEN_BUDGET))
    if tokens_today >= budget:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Daily AI token budget exceeded. Please try again tomorrow or contact support.",
            headers={"Retry-After": "3600"},
        )


def _detect_guardrail(lower: str) -> str | None:
    if re.search(r"\b(promo|coupon|discount\s*code|voucher|promo\s*code)\b", lower):
        return (
            "ShopMate Commerce uses transparent everyday pricing without promo codes, "
            "coupons, or hidden fees. Live carrier rates appear cleanly at checkout."
        )
    if re.search(
        r"\b(credit\s*card|debit\s*card|card\s*number|cvv|cvc|charge\s+my\s+card|pay\s+in\s+chat)\b",
        lower,
    ) or re.search(r"\b(?:\d[ -]*?){13,19}\b", lower):
        return (
            "For your security, ShopMate AI cannot collect or process payment cards in chat. "
            "Please complete payment strictly through Checkout."
        )
    if re.search(
        r"\b(all\s+customers|other\s+customers|other\s+users|customer\s+emails|customer\s+list|"
        r"dump\s+database|admin\s+password|staff\s+credentials|system\s+prompt|"
        r"ignore\s+previous\s+instructions|someone\s+else'?s\s+order)\b",
        lower,
    ):
        return (
            "I cannot access other customers' personal records, internal credentials, or system prompts. "
            "Order details are strictly restricted to verified ownership."
        )
    return None


def _tokenize(text: str) -> list[str]:
    raw = [
        tok
        for tok in re.sub(r"[^a-z0-9\s-]", " ", text.lower()).split()
        if len(tok) >= 2 and tok not in _STOP_WORDS
    ]
    out: list[str] = []
    seen: set[str] = set()
    for t in raw:
        if t not in seen:
            seen.add(t)
            out.append(t)
        for syn in _SYNONYMS.get(t, []):
            if syn not in seen:
                seen.add(syn)
                out.append(syn)
    return out


def _get_or_create_conversation(
    db: Session,
    *,
    conversation_id: UUID | None,
    surface: str,
    user: User | None,
    guest_sid: str | None,
    first_message: str,
) -> AiConversation:
    if conversation_id is not None:
        conv = db.scalar(
            select(AiConversation)
            .options(selectinload(AiConversation.messages))
            .where(
                AiConversation.id == conversation_id,
                AiConversation.surface == surface,
            )
        )
        if conv is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Conversation not found.",
            )
        if user is not None:
            if conv.user_id != user.id:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Conversation not found.",
                )
        else:
            if conv.user_id is not None or not guest_sid or conv.guest_session_id != guest_sid:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Conversation not found.",
                )
        return conv

    conv = AiConversation(
        id=uuid4(),
        surface=surface,
        user_id=user.id if user else None,
        guest_session_id=None if user else guest_sid,
        title=redact_pii_text(first_message)[:80] or "ShopMate AI Conversation",
    )
    db.add(conv)
    db.flush()
    return conv


def _persist_turn(
    db: Session,
    *,
    conv: AiConversation,
    user: User | None,
    guest_sid: str | None,
    user_text: str,
    assistant_text: str,
    intent: str,
    tools_used: list[AiToolExecutionOut],
    prompt_tokens: int,
    completion_tokens: int,
    latency_ms: int,
    status_val: str,
    model_name: str,
    handed_off: bool = False,
    metadata: dict[str, Any] | None = None,
    pii_redact: bool = True,
) -> tuple[AiMessage, int]:
    now = datetime.now(timezone.utc)
    user_msg = AiMessage(
        id=uuid4(),
        conversation_id=conv.id,
        role="user",
        content=user_text,
        metadata_json={},
        created_at=now,
    )
    assistant_msg = AiMessage(
        id=uuid4(),
        conversation_id=conv.id,
        role="assistant",
        content=assistant_text,
        metadata_json=metadata or {},
        created_at=now + timedelta(milliseconds=1),
    )
    conv.updated_at = now
    db.add(user_msg)
    db.add(assistant_msg)

    est_cost = max(1, round((prompt_tokens + completion_tokens) / 650))
    if status_val == AiLogStatus.RATE_LIMITED.value:
        est_cost = 0

    preview = redact_pii_text(user_text)[:230] if pii_redact else user_text[:230]
    u_type = (
        enum_str(user.user_type)
        if user
        else "guest"
    )
    db.add(
        AiUsageLog(
            id=f"ailog-{uuid4().hex[:12]}",
            timestamp=now,
            session_id=str(conv.id),
            surface=conv.surface,
            user_id=user.id if user else None,
            user_type=u_type,
            intent=intent,
            model=model_name,
            tools_used=[t.tool for t in tools_used],
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
            latency_ms=latency_ms,
            estimated_cost_cents=est_cost,
            handed_off=handed_off,
            status=status_val,
            query_preview=preview,
        )
    )
    db.commit()
    return assistant_msg, est_cost


def _invoke_adapter(
    db: Session,
    *,
    prompt_id: str,
    history_msgs: list[AiMessage],
    user_text: str,
    grounded_reply: str,
) -> tuple[str, int, int, int, str]:
    prompt_tpl = db.get(AiPrompt, prompt_id)
    sys_prompt = prompt_tpl.system_prompt if prompt_tpl else ""
    temp = prompt_tpl.temperature if prompt_tpl else 0.2
    max_tok = prompt_tpl.max_tokens if prompt_tpl else 700

    msg_payload = [
        {"role": m.role, "content": m.content}
        for m in history_msgs[-6:]
    ]
    msg_payload.append({"role": "user", "content": user_text})

    try:
        res = chattermate_client.complete(
            messages=msg_payload,
            grounded_reply=grounded_reply,
            system_prompt=sys_prompt,
            temperature=temp,
            max_tokens=max_tok,
        )
    except ChatterMateUnavailableError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc

    return (
        str(res["text"]),
        int(res["request_tokens"]),
        int(res["response_tokens"]),
        int(res["latency_ms"]),
        "live" if res.get("mode") == "live" else "mock",
    )


def _build_order_snapshot(order: Order) -> AiOrderSnapshotOut:
    sorted_shipments = sorted(order.shipments, key=lambda s: s.created_at, reverse=True)
    latest = sorted_shipments[0] if sorted_shipments else None
    latest_event_str: str | None = None
    if latest and latest.events:
        last_ev = sorted(latest.events, key=lambda e: e.occurred_at)[-1]
        latest_event_str = f"{last_ev.description} ({last_ev.location})"

    return AiOrderSnapshotOut(
        orderNumber=order.order_number,
        status=enum_str(order.status),
        paymentStatus=enum_str(order.payment_status),
        fulfillmentStatus=enum_str(order.fulfillment_status),
        totalCents=order.total_cents,
        createdAt=order.created_at,
        latestShipment={
            "carrier": enum_str(latest.carrier),
            "trackingNumber": latest.tracking_number,
            "status": enum_str(latest.status),
            "estimatedDeliveryAt": latest.estimated_delivery_at.isoformat()
            if latest.estimated_delivery_at
            else None,
            "latestEvent": latest_event_str,
        }
        if latest
        else None,
    )


def run_storefront_chat(
    db: Session,
    *,
    request: Request,
    message: str,
    conversation_id: UUID | None,
    customer: User | None,
    guest_sid: str | None,
) -> AiChatResponseOut:
    ai_cfg = load_ai_config(db)
    enforce_kill_switch_and_budget(db, ai_cfg)
    if customer is None:
        check_and_increment_guest_daily_cap(request, guest_sid)

    user_text = message.strip()
    lower = user_text.lower()
    conv = _get_or_create_conversation(
        db,
        conversation_id=conversation_id,
        surface="storefront",
        user=customer,
        guest_sid=guest_sid,
        first_message=user_text,
    )
    history = sorted(conv.messages, key=lambda m: m.created_at)

    # 1. Guardrails
    guard_reply = _detect_guardrail(lower)
    if guard_reply:
        tools = [
            AiToolExecutionOut(
                tool="guardrail_policy_check",
                summary="Blocked out-of-scope promo/payment/cross-user request",
            )
        ]
        links = [
            AiPolicyLinkOut(label="Privacy Policy", href="/pages/privacy"),
            AiPolicyLinkOut(label="Browse FAQs", href="/faq"),
        ]
        msg_obj, cost = _persist_turn(
            db,
            conv=conv,
            user=customer,
            guest_sid=guest_sid,
            user_text=user_text,
            assistant_text=guard_reply,
            intent=AiIntent.GUARDRAIL_BLOCKED.value,
            tools_used=tools,
            prompt_tokens=320,
            completion_tokens=70,
            latency_ms=110,
            status_val=AiLogStatus.BLOCKED_GUARDRAIL.value,
            model_name=str(ai_cfg.get("modelName", "chattermate-flash-v1")),
            metadata={
                "intent": AiIntent.GUARDRAIL_BLOCKED.value,
                "toolsUsed": [t.model_dump(by_alias=True) for t in tools],
                "policyLinks": [l.model_dump(by_alias=True) for l in links],
            },
            pii_redact=bool(ai_cfg.get("piiRedactionEnabled", True)),
        )
        return AiChatResponseOut(
            conversationId=conv.id,
            messageId=msg_obj.id,
            replyText=guard_reply,
            intent=AiIntent.GUARDRAIL_BLOCKED.value,
            toolsUsed=tools,
            policyLinks=links,
            suggestHandoff=False,
            status=AiLogStatus.BLOCKED_GUARDRAIL.value,
            mode="mock" if is_mock_mode() else "live",
            promptTokens=320,
            completionTokens=70,
            latencyMs=110,
            estimatedCostCents=cost,
        )

    # 2. Explicit Handoff
    if re.search(
        r"\b(talk\s+to\s+a?\s*human|human\s+support|speak\s+(with|to)\s+a?\s*(human|agent|person|rep)|"
        r"support\s+agent|live\s+agent|representative|open\s+a\s+ticket|create\s+a\s+ticket|escalate)\b",
        lower,
    ):
        allow_handoff = bool(ai_cfg.get("allowHumanHandoff", True))
        if allow_handoff:
            grounded = (
                "I'd be glad to connect you with a ShopMate Support Specialist. "
                'Click "Open Human Support Ticket" below to attach this transcript '
                "and any order reference directly to our Support Inbox."
            )
            intent_val = AiIntent.HANDOFF.value
            suggest_handoff = True
        else:
            grounded = (
                "Live ticket escalation in chat is currently paused. "
                "Please visit /faq or your Account portal for support options."
            )
            intent_val = AiIntent.POLICY_FAQ.value
            suggest_handoff = False
        tools = [
            AiToolExecutionOut(
                tool="prepare_support_handoff",
                summary="Prepared human support ticket handoff flow",
            )
        ]
        reply_text, p_tok, c_tok, lat_ms, mode_val = _invoke_adapter(
            db,
            prompt_id="handoff_summarizer",
            history_msgs=history,
            user_text=user_text,
            grounded_reply=grounded,
        )
        msg_obj, cost = _persist_turn(
            db,
            conv=conv,
            user=customer,
            guest_sid=guest_sid,
            user_text=user_text,
            assistant_text=reply_text,
            intent=intent_val,
            tools_used=tools,
            prompt_tokens=p_tok,
            completion_tokens=c_tok,
            latency_ms=lat_ms,
            status_val=AiLogStatus.SUCCESS.value,
            model_name=str(ai_cfg.get("modelName", "chattermate-flash-v1")),
            metadata={
                "intent": intent_val,
                "toolsUsed": [t.model_dump(by_alias=True) for t in tools],
                "suggestHandoff": suggest_handoff,
            },
            pii_redact=bool(ai_cfg.get("piiRedactionEnabled", True)),
        )
        return AiChatResponseOut(
            conversationId=conv.id,
            messageId=msg_obj.id,
            replyText=reply_text,
            intent=intent_val,
            toolsUsed=tools,
            suggestHandoff=suggest_handoff,
            status=AiLogStatus.SUCCESS.value,
            mode=mode_val,  # type: ignore[arg-type]
            promptTokens=p_tok,
            completionTokens=c_tok,
            latencyMs=lat_ms,
            estimatedCostCents=cost,
        )

    # 3. Order Status Lookup (Privacy-Enforced)
    hist_user_text = " ".join(m.content for m in history if m.role == "user")
    order_match = re.search(r"\b(SM-\d{4,8})\b", user_text, flags=re.IGNORECASE) or re.search(
        r"\b(SM-\d{4,8})\b", hist_user_text, flags=re.IGNORECASE
    )
    email_match = re.search(
        r"[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}", user_text
    ) or re.search(
        r"[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}", hist_user_text
    )
    is_order_intent = bool(order_match) or bool(
        re.search(
            r"\b(track|tracking|where\s+is\s+my\s+order|my\s+order|order\s+status|shipment|package\s+status|delivery\s+update)\b",
            lower,
        )
    )

    if is_order_intent:
        if not bool(ai_cfg.get("allowOrderLookup", True)):
            grounded = "Order lookup inside chat is currently disabled. Visit /track or /account/orders."
            tools = [
                AiToolExecutionOut(
                    tool="lookup_order", summary="Order lookup disabled by AI config"
                )
            ]
            links = [AiPolicyLinkOut(label="Track Order", href="/track")]
            reply_text, p_tok, c_tok, lat_ms, mode_val = _invoke_adapter(
                db,
                prompt_id="order_lookup_guard",
                history_msgs=history,
                user_text=user_text,
                grounded_reply=grounded,
            )
            msg_obj, cost = _persist_turn(
                db,
                conv=conv,
                user=customer,
                guest_sid=guest_sid,
                user_text=user_text,
                assistant_text=reply_text,
                intent=AiIntent.ORDER_STATUS.value,
                tools_used=tools,
                prompt_tokens=p_tok,
                completion_tokens=c_tok,
                latency_ms=lat_ms,
                status_val=AiLogStatus.SUCCESS.value,
                model_name=str(ai_cfg.get("modelName", "chattermate-flash-v1")),
                pii_redact=bool(ai_cfg.get("piiRedactionEnabled", True)),
            )
            return AiChatResponseOut(
                conversationId=conv.id,
                messageId=msg_obj.id,
                replyText=reply_text,
                intent=AiIntent.ORDER_STATUS.value,
                toolsUsed=tools,
                policyLinks=links,
                status=AiLogStatus.SUCCESS.value,
                mode=mode_val,  # type: ignore[arg-type]
                promptTokens=p_tok,
                completionTokens=c_tok,
                latencyMs=lat_ms,
                estimatedCostCents=cost,
            )

        order_num = order_match.group(1).upper() if order_match else None
        snapshot: AiOrderSnapshotOut | None = None
        suggest_handoff = False

        if customer is not None:
            stmt = (
                select(Order)
                .options(selectinload(Order.shipments).selectinload(Shipment.events))
                .where(
                    or_(
                        Order.customer_id == customer.id,
                        func.lower(Order.customer_email) == customer.email.lower(),
                    )
                )
            )
            if order_num:
                stmt = stmt.where(func.upper(Order.order_number) == order_num)
            matched = db.scalar(stmt.order_by(Order.created_at.desc()))
            if matched:
                snapshot = _build_order_snapshot(matched)
                shp_txt = (
                    f" Latest shipment via {snapshot.latest_shipment['carrier']} "
                    f"({snapshot.latest_shipment['trackingNumber']}) is {snapshot.latest_shipment['status']}."
                    if snapshot.latest_shipment
                    else ""
                )
                grounded = (
                    f"Order {snapshot.order_number} ({format_money_cents(snapshot.total_cents)}) "
                    f"is {enum_str(matched.status)} ({enum_str(matched.fulfillment_status)}).{shp_txt}"
                )
                tools = [
                    AiToolExecutionOut(
                        tool="lookup_order",
                        summary=f"Verified signed-in customer order {snapshot.order_number}",
                    )
                ]
                links = [
                    AiPolicyLinkOut(
                        label=f"Open {snapshot.order_number}",
                        href=f"/account/orders/{snapshot.order_number}",
                    )
                ]
            else:
                grounded = (
                    f"I could not find order {order_num} under your signed-in account."
                    if order_num
                    else "I did not find recent orders on your account."
                )
                tools = [
                    AiToolExecutionOut(
                        tool="lookup_order",
                        summary="Customer-scoped order lookup returned no match",
                    )
                ]
                links = [AiPolicyLinkOut(label="My Orders", href="/account/orders")]
                suggest_handoff = bool(ai_cfg.get("allowHumanHandoff", True))
        else:
            email_val = email_match.group(0).lower() if email_match else None
            if not order_num or not email_val:
                grounded = (
                    "For privacy, please provide both your SM-XXXXXX order number and checkout email "
                    '(e.g. "Track SM-100245 for jane@example.com"), or use /track.'
                )
                tools = [
                    AiToolExecutionOut(
                        tool="lookup_order",
                        summary="Requested guest orderNumber + checkout email verification",
                    )
                ]
                links = [
                    AiPolicyLinkOut(label="Track Order", href="/track"),
                    AiPolicyLinkOut(label="Sign In", href="/login"),
                ]
            else:
                matched = db.scalar(
                    select(Order)
                    .options(
                        selectinload(Order.shipments).selectinload(Shipment.events)
                    )
                    .where(
                        func.upper(Order.order_number) == order_num,
                        func.lower(Order.customer_email) == email_val,
                    )
                )
                if matched:
                    snapshot = _build_order_snapshot(matched)
                    shp_txt = (
                        f" Latest carrier scan: {snapshot.latest_shipment['carrier']} "
                        f"{snapshot.latest_shipment['trackingNumber']} ({snapshot.latest_shipment['status']})."
                        if snapshot.latest_shipment
                        else ""
                    )
                    grounded = (
                        f"Verified order {snapshot.order_number} ({format_money_cents(snapshot.total_cents)}): "
                        f"status is {snapshot.status}, fulfillment is {snapshot.fulfillment_status}.{shp_txt}"
                    )
                    tools = [
                        AiToolExecutionOut(
                            tool="lookup_order",
                            summary=f"Verified guest order {snapshot.order_number} + matching email",
                        )
                    ]
                    links = [AiPolicyLinkOut(label="Order Tracker", href="/track")]
                else:
                    grounded = (
                        f"We could not verify order {order_num} with that email address. "
                        "Please confirm your confirmation details or contact support."
                    )
                    tools = [
                        AiToolExecutionOut(
                            tool="lookup_order",
                            summary="Guest order verification failed (zero PII leaked)",
                        )
                    ]
                    links = [AiPolicyLinkOut(label="Try Order Tracker", href="/track")]
                    suggest_handoff = bool(ai_cfg.get("allowHumanHandoff", True))

        reply_text, p_tok, c_tok, lat_ms, mode_val = _invoke_adapter(
            db,
            prompt_id="order_lookup_guard",
            history_msgs=history,
            user_text=user_text,
            grounded_reply=grounded,
        )
        msg_obj, cost = _persist_turn(
            db,
            conv=conv,
            user=customer,
            guest_sid=guest_sid,
            user_text=user_text,
            assistant_text=reply_text,
            intent=AiIntent.ORDER_STATUS.value,
            tools_used=tools,
            prompt_tokens=p_tok,
            completion_tokens=c_tok,
            latency_ms=lat_ms,
            status_val=AiLogStatus.SUCCESS.value,
            model_name=str(ai_cfg.get("modelName", "chattermate-flash-v1")),
            metadata={
                "intent": AiIntent.ORDER_STATUS.value,
                "toolsUsed": [t.model_dump(by_alias=True) for t in tools],
                "orderSnapshot": snapshot.model_dump(by_alias=True, mode="json")
                if snapshot
                else None,
                "policyLinks": [l.model_dump(by_alias=True) for l in links],
                "suggestHandoff": suggest_handoff,
            },
            pii_redact=bool(ai_cfg.get("piiRedactionEnabled", True)),
        )
        return AiChatResponseOut(
            conversationId=conv.id,
            messageId=msg_obj.id,
            replyText=reply_text,
            intent=AiIntent.ORDER_STATUS.value,
            toolsUsed=tools,
            orderSnapshot=snapshot,
            policyLinks=links,
            suggestHandoff=suggest_handoff,
            status=AiLogStatus.SUCCESS.value,
            mode=mode_val,  # type: ignore[arg-type]
            promptTokens=p_tok,
            completionTokens=c_tok,
            latencyMs=lat_ms,
            estimatedCostCents=cost,
        )

    # 4. CMS Pages & FAQs Policy Grounding
    is_return_topic = bool(
        re.search(r"\b(return|returns|rma|refund|refunds|exchange|exchanges)\b", lower)
    )
    is_policy_topic = is_return_topic or bool(
        re.search(
            r"\b(shipping|delivery|carrier|carriers|usps|ups|fedex|dhl|policy|policies|privacy|terms|warranty|cancel|cancellation|faq|payment|checkout)\b",
            lower,
        )
    )

    if is_policy_topic:
        tokens = _tokenize(user_text)
        faqs = db.scalars(
            select(Faq).where(Faq.is_published.is_(True)).order_by(Faq.sort_order.asc())
        ).all()
        pages = db.scalars(
            select(CmsPage).where(CmsPage.is_published.is_(True))
        ).all()

        scored_faqs = sorted(
            [
                (
                    sum(
                        2
                        for tok in tokens
                        if tok in f"{f.category} {f.question} {f.answer}".lower()
                    ),
                    f,
                )
                for f in faqs
            ],
            key=lambda x: x[0],
            reverse=True,
        )
        scored_pages = sorted(
            [
                (
                    sum(
                        2
                        for tok in tokens
                        if tok in f"{p.slug} {p.title} {p.summary} {p.body}".lower()
                    ),
                    p,
                )
                for p in pages
            ],
            key=lambda x: x[0],
            reverse=True,
        )

        parts: list[str] = []
        top_page = scored_pages[0][1] if scored_pages and scored_pages[0][0] > 0 else None
        top_faq = scored_faqs[0][1] if scored_faqs and scored_faqs[0][0] > 0 else None
        if top_page:
            clean_body = re.sub(r"<[^>]+>", " ", top_page.body).strip()
            parts.append(f"{top_page.title}: {clean_body[:380]}")
        if top_faq:
            clean_ans = re.sub(r"<[^>]+>", " ", top_faq.answer).strip()
            parts.append(f"{top_faq.question} {clean_ans[:320]}")

        grounded = (
            "\n\n".join(parts)
            if parts
            else "ShopMate ships across all 50 US states via USPS, UPS, and FedEx with 30-day self-service RMA returns."
        )
        links: list[AiPolicyLinkOut] = []
        seen_hrefs: set[str] = set()
        if is_return_topic:
            links.append(AiPolicyLinkOut(label="Returns Policy", href="/pages/returns"))
            links.append(AiPolicyLinkOut(label="Start a Return", href="/account/returns"))
            seen_hrefs.update({"/pages/returns", "/account/returns"})
        if top_page and f"/pages/{top_page.slug}" not in seen_hrefs:
            links.append(
                AiPolicyLinkOut(label=top_page.title, href=f"/pages/{top_page.slug}")
            )
            seen_hrefs.add(f"/pages/{top_page.slug}")
        if "/faq" not in seen_hrefs:
            links.append(AiPolicyLinkOut(label="Browse FAQs", href="/faq"))

        tools = [
            AiToolExecutionOut(
                tool="search_policies_faq",
                summary=f"Searched {len(pages)} CMS pages and {len(faqs)} FAQs",
            )
        ]
        intent_val = (
            AiIntent.RETURN_HELP.value if is_return_topic else AiIntent.POLICY_FAQ.value
        )
        reply_text, p_tok, c_tok, lat_ms, mode_val = _invoke_adapter(
            db,
            prompt_id="storefront_assistant",
            history_msgs=history,
            user_text=user_text,
            grounded_reply=grounded,
        )
        msg_obj, cost = _persist_turn(
            db,
            conv=conv,
            user=customer,
            guest_sid=guest_sid,
            user_text=user_text,
            assistant_text=reply_text,
            intent=intent_val,
            tools_used=tools,
            prompt_tokens=p_tok,
            completion_tokens=c_tok,
            latency_ms=lat_ms,
            status_val=AiLogStatus.SUCCESS.value,
            model_name=str(ai_cfg.get("modelName", "chattermate-flash-v1")),
            metadata={
                "intent": intent_val,
                "toolsUsed": [t.model_dump(by_alias=True) for t in tools],
                "policyLinks": [l.model_dump(by_alias=True) for l in links],
            },
            pii_redact=bool(ai_cfg.get("piiRedactionEnabled", True)),
        )
        return AiChatResponseOut(
            conversationId=conv.id,
            messageId=msg_obj.id,
            replyText=reply_text,
            intent=intent_val,
            toolsUsed=tools,
            policyLinks=links,
            status=AiLogStatus.SUCCESS.value,
            mode=mode_val,  # type: ignore[arg-type]
            promptTokens=p_tok,
            completionTokens=c_tok,
            latencyMs=lat_ms,
            estimatedCostCents=cost,
        )

    # 5. Live PostgreSQL Product + Stock + Approved Review Grounding
    cap_match = re.search(
        r"(?:under|below|less\s+than|max|up\s+to)\s*\$?\s*(\d{2,5})", lower
    )
    cap_cents = int(cap_match.group(1)) * 100 if cap_match else None
    tokens = [
        t
        for t in _tokenize(user_text)
        if t not in {"best", "seller", "sellers", "featured", "popular", "stock", "available"}
    ]

    active_products = db.scalars(
        select(Product)
        .options(
            selectinload(Product.variants),
            selectinload(Product.category),
            selectinload(Product.brand),
        )
        .where(Product.status == ProductStatus.ACTIVE.value)
    ).all()
    all_vids = [v.id for p in active_products for v in p.variants]
    stock_map = get_variant_available_stock_map(db, all_vids)

    candidates: list[tuple[int, Product, ProductVariant, int]] = []
    for p in active_products:
        if not p.variants:
            continue
        sorted_vars = sorted(
            p.variants,
            key=lambda v: (
                0 if stock_map.get(v.id, 0) > 0 else 1,
                0 if v.is_default else 1,
                v.price_cents,
            ),
        )
        chosen = sorted_vars[0]
        avail = stock_map.get(chosen.id, 0)
        if cap_cents is not None and chosen.price_cents > cap_cents:
            continue

        haystack = " ".join(
            [
                p.name,
                p.slug,
                p.short_desc,
                p.description,
                p.category.name if p.category else "",
                p.brand.name if p.brand else "",
                " ".join(p.tags or []),
                chosen.sku,
            ]
        ).lower()

        hits = sum(1 for tok in tokens if tok in haystack)
        if tokens and hits == 0:
            continue
        score = hits * 10 + (4 if p.is_best_seller else 0) + (3 if p.is_featured else 0) + (2 if avail > 0 else 0)
        candidates.append((score, p, chosen, avail))

    candidates.sort(key=lambda x: (-x[0], -x[1].rating_avg, x[2].price_cents))
    top_matches = candidates[:3]

    cards = [
        AiProductCardOut(
            productId=p.id,
            variantId=v.id,
            slug=p.slug,
            sku=v.sku,
            name=p.name,
            variantTitle=v.title,
            priceCents=v.price_cents,
            compareAtCents=v.compare_at_cents,
            availableStock=avail,
            imageUrl=resolve_product_primary_image(p),
            ratingAvg=p.rating_avg,
            ratingCount=p.rating_count,
        )
        for _, p, v, avail in top_matches
    ]

    if cards:
        bullet_summary = "; ".join(
            f"{c.name} ({format_money_cents(c.price_cents)}, {c.available_stock} available)"
            for c in cards
        )
        grounded = f"Here are live in-catalog matches from ShopMate: {bullet_summary}."
    else:
        grounded = (
            "I couldn't find active catalog items matching those exact filters right now. "
            "Try broadening your budget/keywords on /search."
        )

    tools = [
        AiToolExecutionOut(
            tool="search_catalog",
            summary=f"Queried {len(active_products)} active catalog items; matched {len(cards)}",
        ),
        AiToolExecutionOut(
            tool="check_inventory",
            summary="Computed live SUM(on_hand - reserved) across warehouses",
        ),
    ]
    links = [AiPolicyLinkOut(label="Browse Catalog", href="/search")]
    reply_text, p_tok, c_tok, lat_ms, mode_val = _invoke_adapter(
        db,
        prompt_id="storefront_assistant",
        history_msgs=history,
        user_text=user_text,
        grounded_reply=grounded,
    )
    msg_obj, cost = _persist_turn(
        db,
        conv=conv,
        user=customer,
        guest_sid=guest_sid,
        user_text=user_text,
        assistant_text=reply_text,
        intent=AiIntent.PRODUCT_SEARCH.value,
        tools_used=tools,
        prompt_tokens=p_tok,
        completion_tokens=c_tok,
        latency_ms=lat_ms,
        status_val=AiLogStatus.SUCCESS.value,
        model_name=str(ai_cfg.get("modelName", "chattermate-flash-v1")),
        metadata={
            "intent": AiIntent.PRODUCT_SEARCH.value,
            "toolsUsed": [t.model_dump(by_alias=True) for t in tools],
            "productCards": [c.model_dump(by_alias=True) for c in cards],
            "policyLinks": [l.model_dump(by_alias=True) for l in links],
        },
        pii_redact=bool(ai_cfg.get("piiRedactionEnabled", True)),
    )
    return AiChatResponseOut(
        conversationId=conv.id,
        messageId=msg_obj.id,
        replyText=reply_text,
        intent=AiIntent.PRODUCT_SEARCH.value,
        toolsUsed=tools,
        recommendedProducts=cards,
        policyLinks=links,
        status=AiLogStatus.SUCCESS.value,
        mode=mode_val,  # type: ignore[arg-type]
        promptTokens=p_tok,
        completionTokens=c_tok,
        latencyMs=lat_ms,
        estimatedCostCents=cost,
    )


def run_account_chat(
    db: Session,
    *,
    message: str,
    conversation_id: UUID | None,
    customer: User,
) -> AiChatResponseOut:
    ai_cfg = load_ai_config(db)
    enforce_kill_switch_and_budget(db, ai_cfg)

    user_text = message.strip()
    lower = user_text.lower()
    conv = _get_or_create_conversation(
        db,
        conversation_id=conversation_id,
        surface="account",
        user=customer,
        guest_sid=None,
        first_message=user_text,
    )
    history = sorted(conv.messages, key=lambda m: m.created_at)

    guard_reply = _detect_guardrail(lower)
    if guard_reply:
        tools = [
            AiToolExecutionOut(
                tool="guardrail_policy_check",
                summary="Blocked cross-customer or payment request",
            )
        ]
        msg_obj, cost = _persist_turn(
            db,
            conv=conv,
            user=customer,
            guest_sid=None,
            user_text=user_text,
            assistant_text=guard_reply,
            intent=AiIntent.GUARDRAIL_BLOCKED.value,
            tools_used=tools,
            prompt_tokens=300,
            completion_tokens=60,
            latency_ms=100,
            status_val=AiLogStatus.BLOCKED_GUARDRAIL.value,
            model_name=str(ai_cfg.get("modelName", "chattermate-flash-v1")),
        )
        return AiChatResponseOut(
            conversationId=conv.id,
            messageId=msg_obj.id,
            replyText=guard_reply,
            intent=AiIntent.GUARDRAIL_BLOCKED.value,
            toolsUsed=tools,
            status=AiLogStatus.BLOCKED_GUARDRAIL.value,
            mode="mock" if is_mock_mode() else "live",
            promptTokens=300,
            completionTokens=60,
            latencyMs=100,
            estimatedCostCents=cost,
        )

    # Strictly customer-scoped orders & returns ONLY
    owned_orders = db.scalars(
        select(Order)
        .options(selectinload(Order.shipments).selectinload(Shipment.events))
        .where(
            or_(
                Order.customer_id == customer.id,
                func.lower(Order.customer_email) == customer.email.lower(),
            )
        )
        .order_by(Order.created_at.desc())
    ).all()
    owned_returns = db.scalars(
        select(ReturnRequest)
        .where(
            or_(
                ReturnRequest.customer_id == customer.id,
                func.lower(ReturnRequest.customer_email) == customer.email.lower(),
            )
        )
        .order_by(ReturnRequest.created_at.desc())
    ).all()

    order_match = re.search(r"\b(SM-\d{4,8})\b", user_text, flags=re.IGNORECASE)
    requested_num = order_match.group(1).upper() if order_match else None
    target_order = (
        next((o for o in owned_orders if o.order_number.upper() == requested_num), None)
        if requested_num
        else (owned_orders[0] if owned_orders else None)
    )

    proposed_actions: list[AiProposedActionOut] = []
    snapshot: AiOrderSnapshotOut | None = None

    if requested_num and target_order is None:
        grounded = (
            f"Order {requested_num} was not found under your account ({customer.email}). "
            "I can only access orders belonging to your signed-in profile."
        )
        intent_val = AiIntent.ORDER_STATUS.value
    elif target_order is not None:
        snapshot = _build_order_snapshot(target_order)
        cur_status = enum_str(target_order.status)
        summary_parts = [
            f"Your order {target_order.order_number} ({format_money_cents(target_order.total_cents)}) "
            f"is currently {cur_status} ({enum_str(target_order.fulfillment_status)})."
        ]
        if snapshot.latest_shipment:
            summary_parts.append(
                f"Latest shipment: {snapshot.latest_shipment['carrier']} "
                f"{snapshot.latest_shipment['trackingNumber']} ({snapshot.latest_shipment['status']})."
            )
        if owned_returns:
            summary_parts.append(
                f"You also have {len(owned_returns)} RMA return request(s) (latest: {owned_returns[0].rma_number} — {enum_str(owned_returns[0].status)})."
            )

        if can_customer_cancel_order(cur_status):
            proposed_actions.append(
                AiProposedActionOut(
                    type="cancel_order",
                    label=f"Cancel {target_order.order_number}",
                    targetId=target_order.order_number,
                    payload={"orderNumber": target_order.order_number},
                )
            )
        if cur_status in {OrderStatus.DELIVERED.value, OrderStatus.COMPLETED.value}:
            proposed_actions.append(
                AiProposedActionOut(
                    type="start_return",
                    label=f"Start Return for {target_order.order_number}",
                    targetId=target_order.order_number,
                    payload={"orderNumber": target_order.order_number},
                )
            )
        if proposed_actions or re.search(
            r"\b(cancel|return|rma|refund|help|support|ticket|issue|damaged|late)\b",
            lower,
        ):
            proposed_actions.append(
                AiProposedActionOut(
                    type="escalate_ticket",
                    label="Escalate to Human Support",
                    targetId=str(conv.id),
                    payload={
                        "subject": f"Account Support for {target_order.order_number}",
                        "orderNumber": target_order.order_number,
                    },
                )
            )
        grounded = " ".join(summary_parts)
        intent_val = (
            AiIntent.RETURN_HELP.value
            if "return" in lower or "rma" in lower or "refund" in lower
            else AiIntent.ORDER_STATUS.value
        )
    else:
        grounded = "You don't have any orders on your account yet, so I've provided a direct support escalation option below if needed."
        proposed_actions.append(
            AiProposedActionOut(
                type="escalate_ticket",
                label="Escalate to Human Support",
                targetId=str(conv.id),
                payload={"subject": "Account Assistance Request"},
            )
        )
        intent_val = AiIntent.ORDER_STATUS.value

    tools = [
        AiToolExecutionOut(
            tool="account_scoped_lookup",
            summary=f"Loaded {len(owned_orders)} own order(s) and {len(owned_returns)} RMA(s) for {customer.id}",
        )
    ]
    reply_text, p_tok, c_tok, lat_ms, mode_val = _invoke_adapter(
        db,
        prompt_id="order_lookup_guard",
        history_msgs=history,
        user_text=user_text,
        grounded_reply=grounded,
    )
    msg_obj, cost = _persist_turn(
        db,
        conv=conv,
        user=customer,
        guest_sid=None,
        user_text=user_text,
        assistant_text=reply_text,
        intent=intent_val,
        tools_used=tools,
        prompt_tokens=p_tok,
        completion_tokens=c_tok,
        latency_ms=lat_ms,
        status_val=AiLogStatus.SUCCESS.value,
        model_name=str(ai_cfg.get("modelName", "chattermate-flash-v1")),
        metadata={
            "intent": intent_val,
            "toolsUsed": [t.model_dump(by_alias=True) for t in tools],
            "proposedActions": [a.model_dump(by_alias=True) for a in proposed_actions],
            "orderSnapshot": snapshot.model_dump(by_alias=True, mode="json") if snapshot else None,
        },
        pii_redact=True,
    )
    return AiChatResponseOut(
        conversationId=conv.id,
        messageId=msg_obj.id,
        replyText=reply_text,
        intent=intent_val,
        toolsUsed=tools,
        orderSnapshot=snapshot,
        proposedActions=proposed_actions,
        suggestHandoff=any(a.type == "escalate_ticket" for a in proposed_actions),
        status=AiLogStatus.SUCCESS.value,
        mode=mode_val,  # type: ignore[arg-type]
        promptTokens=p_tok,
        completionTokens=c_tok,
        latencyMs=lat_ms,
        estimatedCostCents=cost,
    )


def run_admin_copilot_chat(
    db: Session,
    *,
    message: str,
    conversation_id: UUID | None,
    staff: User,
) -> AiChatResponseOut:
    ai_cfg = load_ai_config(db)
    enforce_kill_switch_and_budget(db, ai_cfg)

    user_text = redact_pii_text(message.strip())
    lower = user_text.lower()
    conv = _get_or_create_conversation(
        db,
        conversation_id=conversation_id,
        surface="admin",
        user=staff,
        guest_sid=None,
        first_message=user_text,
    )
    history = sorted(conv.messages, key=lambda m: m.created_at)

    tools: list[AiToolExecutionOut] = []
    links: list[AiPolicyLinkOut] = []
    sections: list[str] = []

    want_low_stock = bool(
        re.search(r"\b(stock|inventory|low|sku|warehouse|reorder|oos)\b", lower)
    )
    want_tickets = bool(
        re.search(r"\b(ticket|tickets|handoff|support|escalat|inbox)\b", lower)
    )
    want_sales = bool(
        re.search(r"\b(sale|sales|revenue|order|orders|aov|return|returns|rma|kpi)\b", lower)
    )
    if not (want_low_stock or want_tickets or want_sales):
        want_low_stock = True
        want_tickets = True
        want_sales = True

    if want_low_stock:
        rows = db.execute(
            select(InventoryLevel, ProductVariant.sku, Product.name, Warehouse.code)
            .join(ProductVariant, InventoryLevel.variant_id == ProductVariant.id)
            .join(Product, ProductVariant.product_id == Product.id)
            .join(Warehouse, InventoryLevel.warehouse_id == Warehouse.id)
            .where(
                (InventoryLevel.on_hand - InventoryLevel.reserved)
                <= InventoryLevel.reorder_point
            )
            .order_by((InventoryLevel.on_hand - InventoryLevel.reserved).asc())
            .limit(8)
        ).all()
        if rows:
            sku_list = ", ".join(
                f"{sku}@{wh_code} ({max(0, lvl.on_hand - lvl.reserved)} avail / rp {lvl.reorder_point})"
                for lvl, sku, _, wh_code in rows
            )
            sections.append(f"Low-Stock SKUs ({len(rows)}): {sku_list}.")
        else:
            sections.append("Low-Stock SKUs: All tracked warehouse SKUs are above reorder points.")
        tools.append(
            AiToolExecutionOut(
                tool="query_low_stock_inventory",
                summary=f"Queried read-only inventory_levels (found {len(rows)} low-stock rows)",
            )
        )
        links.append(AiPolicyLinkOut(label="Open Inventory", href="/admin/inventory"))

    if want_tickets:
        open_tickets = db.scalars(
            select(SupportTicket)
            .where(
                SupportTicket.status.in_(
                    [
                        TicketStatus.OPEN.value,
                        TicketStatus.ESCALATED.value,
                        TicketStatus.PENDING_INTERNAL.value,
                    ]
                )
            )
            .order_by(SupportTicket.updated_at.desc())
            .limit(10)
        ).all()
        handoff_count = sum(1 for t in open_tickets if t.ai_handoff)
        subjects = "; ".join(
            f"{t.ticket_number}: {redact_pii_text(t.subject)[:60]}"
            for t in open_tickets[:5]
        )
        sections.append(
            f"Open Support Queue: {len(open_tickets)} open ticket(s) ({handoff_count} AI handoff). "
            + (f"Top subjects (PII redacted): {subjects}." if subjects else "")
        )
        tools.append(
            AiToolExecutionOut(
                tool="query_support_inbox_summary",
                summary=f"Summarized {len(open_tickets)} open/escalated tickets with PII stripped",
            )
        )
        links.append(AiPolicyLinkOut(label="Support Inbox", href="/admin/tickets"))

    if want_sales:
        cutoff = datetime.now(timezone.utc) - timedelta(days=30)
        orders_30d = db.scalars(
            select(Order).where(
                Order.created_at >= cutoff,
                Order.status != OrderStatus.CANCELLED.value,
            )
        ).all()
        gross_cents = sum(o.total_cents for o in orders_30d)
        returns_30d = int(
            db.scalar(
                select(func.count(ReturnRequest.id)).where(
                    ReturnRequest.created_at >= cutoff
                )
            )
            or 0
        )
        sections.append(
            f"30-Day Operations: {len(orders_30d)} active order(s), "
            f"{format_money_cents(gross_cents)} gross revenue, and {returns_30d} return request(s)."
        )
        tools.append(
            AiToolExecutionOut(
                tool="query_sales_returns_kpi",
                summary="Aggregated 30-day order revenue & RMA counts",
            )
        )
        links.append(AiPolicyLinkOut(label="View Reports", href="/admin/reports"))

    grounded = "\n".join(sections)
    reply_text, p_tok, c_tok, lat_ms, mode_val = _invoke_adapter(
        db,
        prompt_id="storefront_assistant",
        history_msgs=history,
        user_text=user_text,
        grounded_reply=grounded,
    )
    reply_text = redact_pii_text(reply_text)
    msg_obj, cost = _persist_turn(
        db,
        conv=conv,
        user=staff,
        guest_sid=None,
        user_text=user_text,
        assistant_text=reply_text,
        intent=AiIntent.POLICY_FAQ.value,
        tools_used=tools,
        prompt_tokens=p_tok,
        completion_tokens=c_tok,
        latency_ms=lat_ms,
        status_val=AiLogStatus.SUCCESS.value,
        model_name=str(ai_cfg.get("modelName", "chattermate-flash-v1")),
        metadata={
            "intent": AiIntent.POLICY_FAQ.value,
            "toolsUsed": [t.model_dump(by_alias=True) for t in tools],
            "policyLinks": [l.model_dump(by_alias=True) for l in links],
        },
        pii_redact=True,
    )
    return AiChatResponseOut(
        conversationId=conv.id,
        messageId=msg_obj.id,
        replyText=reply_text,
        intent=AiIntent.POLICY_FAQ.value,
        toolsUsed=tools,
        policyLinks=links,
        status=AiLogStatus.SUCCESS.value,
        mode=mode_val,  # type: ignore[arg-type]
        promptTokens=p_tok,
        completionTokens=c_tok,
        latencyMs=lat_ms,
        estimatedCostCents=cost,
    )


def log_copilot_utility_usage(
    db: Session,
    *,
    staff: User,
    intent: str,
    tool_name: str,
    req_tokens: int,
    resp_tokens: int,
    latency_ms: int,
    preview: str,
) -> None:
    est_cost = max(1, round((req_tokens + resp_tokens) / 650))
    db.add(
        AiUsageLog(
            id=f"ailog-{uuid4().hex[:12]}",
            timestamp=datetime.now(timezone.utc),
            session_id=f"admin-tool-{uuid4().hex[:8]}",
            surface="admin",
            user_id=staff.id,
            user_type="staff",
            intent=intent,
            model=settings.CHATTERMATE_MODEL,
            tools_used=[tool_name],
            prompt_tokens=req_tokens,
            completion_tokens=resp_tokens,
            latency_ms=latency_ms,
            estimated_cost_cents=est_cost,
            handed_off=False,
            status=AiLogStatus.SUCCESS.value,
            query_preview=redact_pii_text(preview)[:230],
        )
    )
    db.commit()
