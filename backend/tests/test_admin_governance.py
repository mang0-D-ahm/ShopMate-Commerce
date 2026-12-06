from __future__ import annotations

from datetime import datetime, timezone
from uuid import uuid4

from fastapi.testclient import TestClient
import pyotp
from sqlalchemy import delete, select

from app.core.database import SessionLocal
from app.core.security import decrypt_mfa_secret
from app.models.catalog import Product
from app.models.support import ProductQuestion, Review, SupportTicket, TicketMessage
from app.models.system import AuditLog, StoreSettings
from app.models.users import User


def _login_staff(client: TestClient, role: str) -> str:
    with SessionLocal() as db:
        staff = db.scalar(
            select(User)
            .where(User.staff_role == role, User.status == "active")
            .order_by(User.id.asc())
        )
        assert staff is not None and staff.mfa_secret
        email = staff.email
        secret = decrypt_mfa_secret(staff.mfa_secret)
        assert secret

    s1 = client.post(
        "/v1/auth/admin/login",
        json={"email": email, "password": "AdminShopMate123!"},
    )
    assert s1.status_code == 200, s1.text
    code = pyotp.TOTP(secret).now()
    s2 = client.post(
        "/v1/auth/admin/mfa/verify",
        json={"challengeToken": s1.json()["challengeToken"], "code": code},
    )
    assert s2.status_code == 200, s2.text
    return email


def test_customers_360_and_analyst_pii_masking(client: TestClient) -> None:
    _login_staff(client, "super_admin")
    list_res = client.get("/v1/admin/customers", params={"q": "customer@example.com"})
    assert list_res.status_code == 200
    assert len(list_res.json()) >= 1
    assert list_res.json()[0]["lifetimeValueCents"] > 0

    full_detail = client.get("/v1/admin/customers/cust-01")
    assert full_detail.status_code == 200
    full_json = full_detail.json()
    assert full_json["email"] == "customer@example.com"
    assert len(full_json["addresses"]) >= 1
    assert full_json["addresses"][0]["line1"] != "[REDACTED STREET]"

    # Analyst gets masked PII and 403 on status update
    client.cookies.clear()
    _login_staff(client, "analyst")
    masked_detail = client.get("/v1/admin/customers/cust-01")
    assert masked_detail.status_code == 200
    masked_json = masked_detail.json()
    assert masked_json["email"] == "c***@example.com"
    assert masked_json["addresses"][0]["line1"] == "[REDACTED STREET]"

    deny_status = client.patch(
        "/v1/admin/customers/cust-01/status",
        json={"status": "suspended"},
    )
    assert deny_status.status_code == 403

    with SessionLocal() as db:
        db.execute(delete(AuditLog).where(AuditLog.action == "auth.staff.login"))
        db.commit()


def test_support_inbox_and_internal_notes_isolation(client: TestClient) -> None:
    with SessionLocal() as db:
        ticket = db.scalar(
            select(SupportTicket).where(
                SupportTicket.customer_id == "cust-01",
                SupportTicket.status != "closed",
            )
        )
        assert ticket is not None
        ticket_id = ticket.id
        orig_status = ticket.status

    created_msg_ids: list[str] = []
    public_text = f"Public update from specialist {uuid4().hex[:6]}"
    internal_text = f"INTERNAL ONLY NOTE {uuid4().hex[:6]}"

    try:
        _login_staff(client, "support")
        pub_res = client.post(
            f"/v1/admin/tickets/{ticket_id}/messages",
            json={"body": public_text, "isInternalNote": False},
        )
        assert pub_res.status_code == 200, pub_res.text

        int_res = client.post(
            f"/v1/admin/tickets/{ticket_id}/messages",
            json={"body": internal_text, "isInternalNote": True},
        )
        assert int_res.status_code == 200, int_res.text

        admin_view = client.get(f"/v1/admin/tickets/{ticket_id}")
        assert admin_view.status_code == 200
        admin_bodies = [m["body"] for m in admin_view.json()["messages"]]
        assert public_text in admin_bodies
        assert internal_text in admin_bodies
        created_msg_ids = [
            m["id"]
            for m in admin_view.json()["messages"]
            if m["body"] in {public_text, internal_text}
        ]

        # Customer view exposes public reply only, never internal staff note
        client.cookies.clear()
        cust_login = client.post(
            "/v1/auth/customer/login",
            json={"email": "customer@example.com", "password": "ShopMateDemo123!"},
        )
        assert cust_login.status_code == 200
        cust_view = client.get(f"/v1/account/tickets/{ticket_id}")
        assert cust_view.status_code == 200
        cust_bodies = [m["body"] for m in cust_view.json()["messages"]]
        assert public_text in cust_bodies
        assert internal_text not in cust_bodies
    finally:
        with SessionLocal() as db:
            if created_msg_ids:
                db.execute(
                    delete(TicketMessage).where(TicketMessage.id.in_(created_msg_ids))
                )
            tkt = db.get(SupportTicket, ticket_id)
            if tkt:
                tkt.status = orig_status
            db.execute(
                delete(AuditLog).where(
                    AuditLog.action.in_(
                        ["auth.staff.login", "ticket.reply", "ticket.internal_note"]
                    )
                )
            )
            db.commit()


def test_moderation_and_cms_crud_with_audit_logs(client: TestClient) -> None:
    with SessionLocal() as db:
        product = db.scalar(select(Product).where(Product.status == "active"))
        assert product is not None
        product_id = product.id

    temp_rev_id = f"rev-gov-{uuid4().hex[:8]}"
    temp_pq_id = f"pq-gov-{uuid4().hex[:8]}"
    created_page_id: str | None = None
    created_faq_id: str | None = None

    try:
        with SessionLocal() as db:
            now = datetime.now(timezone.utc)
            db.add(
                Review(
                    id=temp_rev_id,
                    product_id=product_id,
                    customer_id="cust-01",
                    author_name="Clara Vance",
                    rating=5,
                    title="Temporary Gov Test Review",
                    body="Testing moderation workflow.",
                    verified_purchase=True,
                    status="pending",
                    helpful_count=0,
                    created_at=now,
                )
            )
            db.add(
                ProductQuestion(
                    id=temp_pq_id,
                    product_id=product_id,
                    customer_id="cust-01",
                    author_name="Clara Vance",
                    question="Does this support US 110V?",
                    answers=[],
                    created_at=now,
                )
            )
            db.commit()

        _login_staff(client, "catalog")

        mod_res = client.patch(
            f"/v1/admin/reviews/{temp_rev_id}",
            json={"status": "approved"},
        )
        assert mod_res.status_code == 200
        assert mod_res.json()["status"] == "approved"

        ans_res = client.post(
            f"/v1/admin/questions/{temp_pq_id}/answer",
            json={"body": "Yes, universal 110V-240V supported."},
        )
        assert ans_res.status_code == 200
        assert len(ans_res.json()["answers"]) == 1

        page_slug = f"gov-test-page-{uuid4().hex[:6]}"
        page_res = client.post(
            "/v1/admin/cms/pages",
            json={
                "slug": page_slug,
                "title": "Temp Governance Policy",
                "summary": "Summary text",
                "body": "Policy body",
                "isPublished": True,
            },
        )
        assert page_res.status_code == 201
        created_page_id = page_res.json()["id"]

        assert (
            client.patch(
                f"/v1/admin/cms/pages/{created_page_id}",
                json={"title": "Updated Governance Policy"},
            ).status_code
            == 200
        )
        assert (
            client.delete(f"/v1/admin/cms/pages/{created_page_id}").status_code == 200
        )
        created_page_id = None

        faq_res = client.post(
            "/v1/admin/cms/faqs",
            json={
                "category": "Shipping",
                "question": "Temp FAQ question?",
                "answer": "Temp FAQ answer.",
                "sortOrder": 99,
            },
        )
        assert faq_res.status_code == 201
        created_faq_id = faq_res.json()["id"]
        assert client.delete(f"/v1/admin/cms/faqs/{created_faq_id}").status_code == 200
        created_faq_id = None

        with SessionLocal() as db:
            actions = db.scalars(
                select(AuditLog.action).where(AuditLog.entity_id == temp_rev_id)
            ).all()
            assert "review.moderate" in actions
    finally:
        with SessionLocal() as db:
            db.execute(delete(Review).where(Review.id == temp_rev_id))
            db.execute(delete(ProductQuestion).where(ProductQuestion.id == temp_pq_id))
            if created_page_id:
                db.execute(delete(AuditLog).where(AuditLog.entity_id == created_page_id))
            db.execute(
                delete(AuditLog).where(
                    AuditLog.action.in_(
                        [
                            "auth.staff.login",
                            "review.moderate",
                            "question.answer",
                            "cms.page.create",
                            "cms.page.update",
                            "cms.page.delete",
                            "cms.faq.create",
                            "cms.faq.delete",
                        ]
                    )
                )
            )
            db.commit()


def test_reports_metrics_and_csv_export(client: TestClient) -> None:
    try:
        _login_staff(client, "analyst")
        for endpoint in ["sales", "inventory", "returns", "fulfillment"]:
            res = client.get(f"/v1/admin/reports/{endpoint}")
            assert res.status_code == 200, res.text

        sales_data = client.get("/v1/admin/reports/sales", params={"range": "all"}).json()
        assert isinstance(sales_data["grossRevenueCents"], int)
        assert sales_data["grossRevenueCents"] > 0

        csv_res = client.get("/v1/admin/reports/sales/export.csv")
        assert csv_res.status_code == 200
        assert "text/csv" in csv_res.headers["content-type"]
        assert "Category,Units Sold,Revenue (Cents),Revenue (USD)" in csv_res.text

        with SessionLocal() as db:
            exp_audit = db.scalar(
                select(AuditLog).where(
                    AuditLog.action == "report.export",
                    AuditLog.entity_id == "sales",
                )
            )
            assert exp_audit is not None
    finally:
        with SessionLocal() as db:
            db.execute(
                delete(AuditLog).where(
                    AuditLog.action.in_(["auth.staff.login", "report.export"])
                )
            )
            db.commit()


def test_staff_safeguards_and_strict_super_admin_gates(client: TestClient) -> None:
    invited_staff_id: str | None = None
    demoted_other_supers: list[str] = []

    with SessionLocal() as db:
        other_supers = db.scalars(
            select(User).where(
                User.user_type == "staff",
                User.staff_role == "super_admin",
                User.status == "active",
                User.id != "staff-01",
            )
        ).all()
        for other in other_supers:
            demoted_other_supers.append(other.id)
            other.status = "suspended"
        db.commit()

    try:
        # store_manager & analyst get 403 on /staff & /settings
        for role in ["store_manager", "analyst"]:
            client.cookies.clear()
            _login_staff(client, role)
            assert client.get("/v1/admin/staff").status_code == 403
            assert client.get("/v1/admin/settings").status_code == 403

        # super_admin passes and manages staff cleanly
        client.cookies.clear()
        _login_staff(client, "super_admin")

        assert (
            client.get("/v1/admin/staff/rbac-matrix").status_code == 200
        )

        # Cannot demote or suspend sole active super_admin (staff-01)
        assert (
            client.patch(
                "/v1/admin/staff/staff-01/role",
                json={"role": "store_manager"},
            ).status_code
            == 409
        )
        assert (
            client.patch(
                "/v1/admin/staff/staff-01/status",
                json={"status": "suspended"},
            ).status_code
            == 409
        )

        invite_email = f"temp.staff.{uuid4().hex[:6]}@shopmate.com"
        inv = client.post(
            "/v1/admin/staff/invite",
            json={
                "firstName": "Morgan",
                "lastName": "Lee",
                "email": invite_email,
                "role": "support",
            },
        )
        assert inv.status_code == 201, inv.text
        invited_staff_id = inv.json()["staff"]["id"]
        assert inv.json()["temporaryPassword"]

        role_chg = client.patch(
            f"/v1/admin/staff/{invited_staff_id}/role",
            json={"role": "catalog"},
        )
        assert role_chg.status_code == 200
        assert role_chg.json()["staffRole"] == "catalog"

        mfa_reset = client.post(
            f"/v1/admin/staff/{invited_staff_id}/reset-mfa"
        )
        assert mfa_reset.status_code == 200
        assert mfa_reset.json()["mfaEnabled"] is False
    finally:
        with SessionLocal() as db:
            for sup_id in demoted_other_supers:
                sup = db.get(User, sup_id)
                if sup:
                    sup.status = "active"
            primary_sa = db.get(User, "staff-01")
            if primary_sa:
                primary_sa.staff_role = "super_admin"
                primary_sa.status = "active"
                from app.core.rbac import get_permissions_for_role
                primary_sa.permissions = get_permissions_for_role("super_admin")
            if invited_staff_id:
                db.execute(delete(User).where(User.id == invited_staff_id))
            db.execute(
                delete(AuditLog).where(
                    AuditLog.action.in_(
                        [
                            "auth.staff.login",
                            "staff.invite",
                            "staff.role_update",
                            "staff.mfa_reset",
                        ]
                    )
                )
            )
            db.commit()


def test_audit_logs_immutability_and_settings(client: TestClient) -> None:
    with SessionLocal() as db:
        orig_settings = db.get(StoreSettings, "default")
        orig_config = dict(orig_settings.config) if orig_settings else None

    created_method_id: str | None = None

    try:
        _login_staff(client, "super_admin")

        # Audit logs are strictly append-only (no PUT / PATCH / DELETE routes)
        assert client.delete("/v1/admin/audit-logs/aud-001").status_code == 404
        assert client.patch("/v1/admin/audit-logs").status_code == 405

        cur = client.get("/v1/admin/settings").json()
        updated_general = {**cur["general"], "storeName": "ShopMate Test Store"}
        upd_res = client.patch(
            "/v1/admin/settings",
            json={"general": updated_general},
        )
        assert upd_res.status_code == 200
        assert upd_res.json()["general"]["storeName"] == "ShopMate Test Store"
        assert upd_res.json()["checkout"]["noTax"] is True
        assert upd_res.json()["checkout"]["noPromos"] is True

        ship_res = client.post(
            "/v1/admin/settings/shipping-methods",
            json={
                "name": "Same-Day Courier Test",
                "carrier": "FedEx",
                "estimatedDays": "Same day",
                "priceCents": 2499,
                "isActive": True,
            },
        )
        assert ship_res.status_code == 201
        created_method_id = ship_res.json()["id"]

        assert (
            client.delete(
                f"/v1/admin/settings/shipping-methods/{created_method_id}"
            ).status_code
            == 200
        )
        created_method_id = None

        audit_res = client.get("/v1/admin/audit-logs", params={"q": "settings"})
        assert audit_res.status_code == 200
        actions = [i["action"] for i in audit_res.json()["items"]]
        assert "settings.update" in actions

        audit_csv = client.get("/v1/admin/audit-logs/export.csv")
        assert audit_csv.status_code == 200
        assert "text/csv" in audit_csv.headers["content-type"]
    finally:
        with SessionLocal() as db:
            if orig_config is not None:
                cur_s = db.get(StoreSettings, "default")
                if cur_s:
                    cur_s.config = orig_config
            db.execute(
                delete(AuditLog).where(
                    AuditLog.action.in_(
                        [
                            "auth.staff.login",
                            "settings.update",
                            "shipping_method.create",
                            "shipping_method.delete",
                        ]
                    )
                )
            )
            db.commit()
