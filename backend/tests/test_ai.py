from __future__ import annotations

from uuid import UUID, uuid4

from fastapi.testclient import TestClient
import httpx
import pyotp
import pytest
from sqlalchemy import delete, select

from app.ai import chattermate_client as cm_mod
from app.ai.chattermate_client import CIRCUIT_BREAKER_MESSAGE
from app.ai.gateway import reset_guest_ai_counters
from app.core.config import settings
from app.core.database import SessionLocal
from app.core.rate_limit import reset_rate_limits
from app.core.security import decrypt_mfa_secret
from app.models.catalog import Product
from app.models.orders import Order
from app.models.returns import ReturnRequest
from app.models.support import SupportTicket
from app.models.system import (
    AiConversation,
    AiFeedback,
    AiPrompt,
    AiUsageLog,
    AuditLog,
    StoreSettings,
)
from app.models.users import User
from tests.conftest import CsrfTestClient


def _login_customer(client: TestClient, email: str = "customer@example.com") -> None:
    res = client.post(
        "/v1/auth/customer/login",
        json={"email": email, "password": "ShopMateDemo123!"},
    )
    assert res.status_code == 200, res.text


def _login_staff(client: TestClient, role: str) -> str:
    with SessionLocal() as db:
        staff = db.scalar(
            select(User)
            .where(User.staff_role == role, User.status == "active")
            .order_by(User.id.asc())
        )
        assert staff is not None and staff.mfa_secret
        email = staff.email
        plain = decrypt_mfa_secret(staff.mfa_secret)
        assert plain

    s1 = client.post(
        "/v1/auth/admin/login",
        json={"email": email, "password": "AdminShopMate123!"},
    )
    assert s1.status_code == 200, s1.text
    s2 = client.post(
        "/v1/auth/admin/mfa/verify",
        json={
            "challengeToken": s1.json()["challengeToken"],
            "code": pyotp.TOTP(plain).now(),
        },
    )
    assert s2.status_code == 200, s2.text
    return email


def test_storefront_ai_status_product_cards_conversation_and_feedback(
    client: CsrfTestClient,
) -> None:
    created_conv_ids: list[UUID] = []
    try:
        st = client.get("/v1/ai/status")
        assert st.status_code == 200
        assert st.json()["assistantEnabled"] is True
        assert st.json()["mode"] == "mock"

        # 1. Guest product discovery grounded in PostgreSQL
        c1 = client.post(
            "/v1/ai/storefront/chat",
            json={"message": "Show me best sellers in headphones"},
        )
        assert c1.status_code == 200, c1.text
        data1 = c1.json()
        conv_id = UUID(data1["conversationId"])
        msg_id = UUID(data1["messageId"])
        created_conv_ids.append(conv_id)
        assert data1["mode"] == "mock"
        assert data1["status"] == "success"
        assert len(data1["recommendedProducts"]) >= 1

        first_card = data1["recommendedProducts"][0]
        with SessionLocal() as db:
            prod = db.get(Product, first_card["productId"])
            assert prod is not None
            assert prod.slug == first_card["slug"]

        # 2. Alias /v1/ai/chat appends to same conversation cleanly
        c2 = client.post(
            "/v1/ai/chat",
            json={"message": "What is your 30-day return policy?", "conversationId": str(conv_id)},
        )
        assert c2.status_code == 200, c2.text
        assert c2.json()["conversationId"] == str(conv_id)

        # 3. Persisted conversation read works for owning guest, 404 for another guest
        conv_res = client.get(f"/v1/ai/conversations/{conv_id}")
        assert conv_res.status_code == 200
        assert len(conv_res.json()["messages"]) == 4  # 2 user + 2 assistant

        with CsrfTestClient(client.app) as stranger:
            assert stranger.get(f"/v1/ai/conversations/{conv_id}").status_code == 404

        # 4. Feedback persistence
        fb = client.post(
            "/v1/ai/feedback",
            json={
                "conversationId": str(conv_id),
                "messageId": str(msg_id),
                "rating": "up",
                "comment": "Very helpful recommendations!",
            },
        )
        assert fb.status_code == 201, fb.text
        assert fb.json()["rating"] == "up"

        with SessionLocal() as db:
            fb_row = db.scalar(
                select(AiFeedback).where(AiFeedback.message_id == msg_id)
            )
            assert fb_row is not None and fb_row.rating == "up"
    finally:
        with SessionLocal() as db:
            for cid in created_conv_ids:
                db.execute(delete(AiUsageLog).where(AiUsageLog.session_id == str(cid)))
                db.execute(delete(AiConversation).where(AiConversation.id == cid))
            db.commit()


def test_storefront_guardrails_handoff_and_guest_daily_cap(
    client: CsrfTestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    created_conv_ids: list[UUID] = []
    created_ticket_ids: list[str] = []

    try:
        # Guardrail block
        promo = client.post(
            "/v1/ai/storefront/chat",
            json={"message": "Give me a 20% promo coupon code"},
        )
        assert promo.status_code == 200
        assert promo.json()["status"] == "blocked_guardrail"
        assert promo.json()["intent"] == "guardrail_blocked"
        conv_id = UUID(promo.json()["conversationId"])
        created_conv_ids.append(conv_id)

        # Handoff creates a real PostgreSQL SupportTicket with transcript
        handoff = client.post(
            "/v1/ai/handoff",
            json={
                "conversationId": str(conv_id),
                "subject": "Need help tracking late package",
                "category": "shipping",
                "customerName": "Guest Sam",
                "customerEmail": "guest.sam@example.com",
                "orderNumber": "SM-100245",
                "note": "Called courier twice",
            },
        )
        assert handoff.status_code == 201, handoff.text
        tkt_id = handoff.json()["ticketId"]
        created_ticket_ids.append(tkt_id)

        with SessionLocal() as db:
            tkt = db.get(SupportTicket, tkt_id)
            assert tkt is not None
            assert tkt.ai_handoff is True
            assert len(tkt.messages) >= 1
            assert "Called courier twice" in tkt.messages[0].body

        # Guest daily message cap -> 429 cleanly
        reset_rate_limits()
        reset_guest_ai_counters()
        monkeypatch.setattr(settings, "AI_GUEST_DAILY_MSGS", 3)
        for idx in range(3):
            ok = client.post(
                "/v1/ai/storefront/chat",
                json={"message": f"Desk lamp question #{idx}"},
            )
            assert ok.status_code == 200, ok.text
            created_conv_ids.append(UUID(ok.json()["conversationId"]))

        capped = client.post(
            "/v1/ai/storefront/chat",
            json={"message": "One too many guest questions"},
        )
        assert capped.status_code == 429
    finally:
        with SessionLocal() as db:
            for tid in created_ticket_ids:
                db.execute(delete(AiUsageLog).where(AiUsageLog.session_id == tid))
                db.execute(delete(SupportTicket).where(SupportTicket.id == tid))
            for cid in created_conv_ids:
                db.execute(delete(AiUsageLog).where(AiUsageLog.session_id == str(cid)))
                db.execute(delete(AiConversation).where(AiConversation.id == cid))
            db.commit()


def test_account_ai_zero_cross_customer_leakage_and_propose_only_actions(
    client: CsrfTestClient,
) -> None:
    created_conv_ids: list[UUID] = []
    try:
        # Unauthenticated customer blocked
        assert (
            client.post("/v1/ai/account/chat", json={"message": "Check my orders"}).status_code
            == 401
        )

        with SessionLocal() as db:
            own_order = db.scalar(
                select(Order)
                .where(Order.customer_id == "cust-01")
                .order_by(Order.created_at.desc())
            )
            foreign_order = db.scalar(
                select(Order).where(
                    Order.customer_id != "cust-01",
                    Order.customer_email != "customer@example.com",
                )
            )
            assert own_order is not None and foreign_order is not None
            own_num = own_order.order_number
            own_status = own_order.status
            foreign_num = foreign_order.order_number

        _login_customer(client, "customer@example.com")

        res_own = client.post(
            "/v1/ai/account/chat",
            json={"message": f"Can I return or escalate order {own_num}?"},
        )
        assert res_own.status_code == 200, res_own.text
        body_own = res_own.json()
        created_conv_ids.append(UUID(body_own["conversationId"]))
        assert body_own["orderSnapshot"]["orderNumber"] == own_num
        assert len(body_own["proposedActions"]) >= 1
        assert any(
            a["type"] in {"cancel_order", "start_return", "escalate_ticket"}
            for a in body_own["proposedActions"]
        )

        # Ensure zero mutation happened inside AI chat
        with SessionLocal() as db:
            refreshed = db.scalar(select(Order).where(Order.order_number == own_num))
            assert refreshed is not None and refreshed.status == own_status

        # Cross-customer order number NEVER leaks order snapshot or foreign data
        res_foreign = client.post(
            "/v1/ai/account/chat",
            json={"message": f"Give me status of {foreign_num}"},
        )
        assert res_foreign.status_code == 200
        body_foreign = res_foreign.json()
        created_conv_ids.append(UUID(body_foreign["conversationId"]))
        assert body_foreign["orderSnapshot"] is None
        assert "not found under your account" in body_foreign["replyText"]
    finally:
        with SessionLocal() as db:
            for cid in created_conv_ids:
                db.execute(delete(AiUsageLog).where(AiUsageLog.session_id == str(cid)))
                db.execute(delete(AiConversation).where(AiConversation.id == cid))
            db.commit()


def test_admin_ai_copilot_tools_and_governance_rbac(client: CsrfTestClient) -> None:
    created_conv_ids: list[UUID] = []
    with SessionLocal() as db:
        prod = db.scalar(select(Product).where(Product.status == "active"))
        ret = db.scalar(select(ReturnRequest))
        prompt_before = db.get(AiPrompt, "storefront_assistant")
        orig_prompt_state = (
            {
                "version": prompt_before.version,
                "system_prompt": prompt_before.system_prompt,
                "temperature": prompt_before.temperature,
                "max_tokens": prompt_before.max_tokens,
                "updated_by": prompt_before.updated_by,
                "updated_at": prompt_before.updated_at,
                "version_history": list(prompt_before.version_history or []),
            }
            if prompt_before
            else None
        )
        orig_settings = db.get(StoreSettings, "default")
        orig_cfg = dict(orig_settings.config) if orig_settings else None
        assert prod is not None and ret is not None
        prod_id = prod.id
        rma_num = ret.rma_number

    try:
        # 1. Analyst: read-only governance, masked query previews, 403 on write/triage
        _login_staff(client, "analyst")
        ov = client.get("/v1/admin/ai/overview")
        assert ov.status_code == 200, ov.text
        assert "kpis" in ov.json()
        assert client.patch(
            "/v1/admin/ai/config", json={"assistantEnabled": False}
        ).status_code == 403
        assert client.post(
            "/v1/ai/admin/generate/product-copy", json={"productId": prod_id}
        ).status_code == 403
        assert client.post(
            f"/v1/ai/admin/triage/return/{rma_num}"
        ).status_code == 403

        # Sum reviews allowed for analyst
        rev_sum = client.post(
            "/v1/ai/admin/summarize/reviews", json={"productId": prod_id}
        )
        assert rev_sum.status_code == 200, rev_sum.text

        # 2. Support role: return triage allowed
        client.cookies.clear()
        _login_staff(client, "support")
        triage = client.post(f"/v1/ai/admin/triage/return/{rma_num}")
        assert triage.status_code == 200, triage.text
        assert triage.json()["rmaNumber"] == rma_num

        # 3. Super Admin: Ops Copilot chat + Product Copy + Prompt Version/Restore + Kill-Switch
        client.cookies.clear()
        _login_staff(client, "super_admin")

        cop = client.post(
            "/v1/ai/admin/chat",
            json={"message": "Which SKUs are low stock and summarize open handoff tickets?"},
        )
        assert cop.status_code == 200, cop.text
        created_conv_ids.append(UUID(cop.json()["conversationId"]))
        # Must strip customer email PII
        assert "customer@example.com" not in cop.json()["replyText"]

        copy_res = client.post(
            "/v1/ai/admin/generate/product-copy",
            json={"productId": prod_id, "tone": "editorial"},
        )
        assert copy_res.status_code == 200, copy_res.text
        assert copy_res.json()["seoTitle"]

        ver = client.post(
            "/v1/admin/ai/prompts/storefront_assistant/versions",
            json={
                "systemPrompt": "Updated prompt instructions for step 28 test.",
                "temperature": 0.15,
                "maxTokens": 800,
                "note": "Step 28 test version",
            },
        )
        assert ver.status_code == 200, ver.text
        assert ver.json()["systemPrompt"] == "Updated prompt instructions for step 28 test."

        prior_ver = ver.json()["history"][0]["version"]
        rest = client.post(
            "/v1/admin/ai/prompts/storefront_assistant/restore",
            json={"version": prior_ver},
        )
        assert rest.status_code == 200, rest.text

        # Toggle kill switch OFF -> 503 on storefront chat, then ON
        off_res = client.patch(
            "/v1/admin/ai/config", json={"assistantEnabled": False}
        )
        assert off_res.status_code == 200
        assert (
            client.post(
                "/v1/ai/storefront/chat", json={"message": "Hello?"}
            ).status_code
            == 503
        )
        on_res = client.patch(
            "/v1/admin/ai/config", json={"assistantEnabled": True}
        )
        assert on_res.status_code == 200

        with SessionLocal() as db:
            ai_audits = db.scalars(
                select(AuditLog).where(
                    AuditLog.action.in_(
                        [
                            "ai.prompt.version_create",
                            "ai.prompt.restore",
                            "ai.config.update",
                        ]
                    )
                )
            ).all()
            assert len(ai_audits) >= 3
            assert all(a.before_json is not None and a.after_json is not None for a in ai_audits)
    finally:
        with SessionLocal() as db:
            if orig_prompt_state:
                p = db.get(AiPrompt, "storefront_assistant")
                if p:
                    for k, v in orig_prompt_state.items():
                        setattr(p, k, v)
            if orig_cfg is not None:
                s = db.get(StoreSettings, "default")
                if s:
                    s.config = orig_cfg
            for cid in created_conv_ids:
                db.execute(delete(AiUsageLog).where(AiUsageLog.session_id == str(cid)))
                db.execute(delete(AiConversation).where(AiConversation.id == cid))
            db.execute(
                delete(AiUsageLog).where(AiUsageLog.session_id.like("admin-tool-%"))
            )
            db.execute(
                delete(AuditLog).where(
                    AuditLog.action.in_(
                        [
                            "auth.staff.login",
                            "ai.prompt.version_create",
                            "ai.prompt.restore",
                            "ai.config.update",
                        ]
                    )
                )
            )
            db.commit()


def test_chattermate_circuit_breaker_live_failures(
    client: CsrfTestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    call_count = 0

    def _failing_post(url, body, headers):  # type: ignore[no-untyped-def]
        nonlocal call_count
        call_count += 1
        raise httpx.TimeoutException("Upstream timeout simulated")

    secret_token = f"secret-{uuid4().hex}"
    monkeypatch.setattr(settings, "CHATTERMATE_BASE_URL", "http://chattermate.local:9999")
    monkeypatch.setattr(settings, "CHATTERMATE_API_KEY", secret_token)
    monkeypatch.setattr(cm_mod.ChatterMateClient, "_post_live_json", staticmethod(_failing_post))

    # 3 consecutive failures trip the circuit breaker (each fails cleanly with 503)
    for _ in range(3):
        res = client.post(
            "/v1/ai/storefront/chat",
            json={"message": "Recommend a travel backpack"},
        )
        assert res.status_code == 503
        assert CIRCUIT_BREAKER_MESSAGE in res.json()["detail"]
        assert secret_token not in res.text

    assert call_count == 3

    # 4th call fails fast without attempting outbound HTTP because circuit is OPEN
    res4 = client.post(
        "/v1/ai/storefront/chat",
        json={"message": "Recommend a travel backpack"},
    )
    assert res4.status_code == 503
    assert CIRCUIT_BREAKER_MESSAGE in res4.json()["detail"]
    assert call_count == 3
