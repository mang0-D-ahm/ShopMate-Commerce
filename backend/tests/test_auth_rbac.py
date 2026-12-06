from __future__ import annotations

from collections.abc import Generator
from uuid import uuid4

from fastapi.testclient import TestClient
import pyotp
import pytest
from sqlalchemy import delete, select

from app.core.config import settings
from app.core.database import SessionLocal
from app.core.rbac import mask_pii_for_role
from app.core.security import STAFF_COOKIE_NAME, verify_password
from app.main import app
from app.models.enums import UserStatus
from app.models.system import AuditLog
from app.models.users import User


@pytest.fixture
def client() -> Generator[TestClient, None, None]:
    with TestClient(app) as c:
        yield c


def _login_staff_with_real_totp(
    client: TestClient, email: str, password: str = "AdminShopMate123!"
) -> dict:
    step1 = client.post(
        "/v1/auth/admin/login",
        json={"email": email, "password": password},
    )
    assert step1.status_code == 200, step1.text
    challenge_token = step1.json()["challengeToken"]

    with SessionLocal() as db:
        staff = db.scalar(select(User).where(User.email == email))
        assert staff is not None
        assert staff.mfa_secret
        code = pyotp.TOTP(staff.mfa_secret).now()

    step2 = client.post(
        "/v1/auth/admin/mfa/verify",
        json={"challengeToken": challenge_token, "code": code},
    )
    assert step2.status_code == 200, step2.text
    return step2.json()


def test_customer_register_rejects_short_password(client: TestClient) -> None:
    res = client.post(
        "/v1/auth/customer/register",
        json={
            "firstName": "Short",
            "lastName": "Pass",
            "email": f"short-{uuid4().hex[:8]}@example.com",
            "password": "TooShort1!",
        },
    )
    assert res.status_code == 422


def test_customer_auth_lifecycle_and_cookie_session(client: TestClient) -> None:
    test_email = f"pytest-cust-{uuid4().hex[:8]}@example.com"
    created_id: str | None = None

    try:
        # 1. Register
        reg = client.post(
            "/v1/auth/customer/register",
            json={
                "firstName": "Avery",
                "lastName": "Lane",
                "email": test_email,
                "password": "StrongPassword123!",
            },
        )
        assert reg.status_code == 201, reg.text
        body = reg.json()
        created_id = body["user"]["id"]
        assert body["user"]["email"] == test_email
        assert "passwordHash" not in body["user"]
        assert "password_hash" not in body["user"]
        assert "shopmate_customer_session" in client.cookies

        # 2. /me via HTTP-only cookie
        me = client.get("/v1/auth/customer/me")
        assert me.status_code == 200
        assert me.json()["user"]["fullName"] == "Avery Lane"

        # 3. Profile update
        upd = client.patch(
            "/v1/auth/customer/profile",
            json={
                "firstName": "Avery",
                "lastName": "Morgan",
                "phone": "(212) 555-0199",
            },
        )
        assert upd.status_code == 200
        assert upd.json()["user"]["fullName"] == "Avery Morgan"
        assert upd.json()["user"]["phone"] == "(212) 555-0199"

        # 4. Change password validation & update
        bad_pw = client.post(
            "/v1/auth/customer/change-password",
            json={
                "currentPassword": "WrongPassword123!",
                "newPassword": "UpdatedPassword123!",
            },
        )
        assert bad_pw.status_code == 401

        short_new = client.post(
            "/v1/auth/customer/change-password",
            json={
                "currentPassword": "StrongPassword123!",
                "newPassword": "short",
            },
        )
        assert short_new.status_code == 422

        ok_pw = client.post(
            "/v1/auth/customer/change-password",
            json={
                "currentPassword": "StrongPassword123!",
                "newPassword": "UpdatedPassword123!",
            },
        )
        assert ok_pw.status_code == 200

        with SessionLocal() as db:
            refreshed = db.get(User, created_id)
            assert refreshed is not None
            assert verify_password("UpdatedPassword123!", refreshed.password_hash)

        # 5. Logout clears cookie
        logout = client.post("/v1/auth/customer/logout")
        assert logout.status_code == 200
        assert client.get("/v1/auth/customer/me").status_code == 401

        # 6. Login with new password succeeds, then soft-delete clears session
        login = client.post(
            "/v1/auth/customer/login",
            json={"email": test_email, "password": "UpdatedPassword123!"},
        )
        assert login.status_code == 200

        deleted = client.delete("/v1/auth/customer/account")
        assert deleted.status_code == 200
        assert client.get("/v1/auth/customer/me").status_code == 401

        blocked_login = client.post(
            "/v1/auth/customer/login",
            json={"email": test_email, "password": "UpdatedPassword123!"},
        )
        assert blocked_login.status_code == 403
    finally:
        if created_id:
            with SessionLocal() as db:
                db.execute(delete(User).where(User.id == created_id))
                db.commit()


def test_strict_realm_isolation(client: TestClient) -> None:
    # Customer cannot sign in via Admin Portal
    cust_on_admin = client.post(
        "/v1/auth/admin/login",
        json={"email": "customer@example.com", "password": "ShopMateDemo123!"},
    )
    assert cust_on_admin.status_code == 403

    # Staff cannot sign in via Customer Portal
    staff_on_cust = client.post(
        "/v1/auth/customer/login",
        json={"email": "superadmin@example.com", "password": "AdminShopMate123!"},
    )
    assert staff_on_cust.status_code == 403

    # Customer cookie fails on /v1/auth/admin/me
    cust_login = client.post(
        "/v1/auth/customer/login",
        json={"email": "customer@example.com", "password": "ShopMateDemo123!"},
    )
    assert cust_login.status_code == 200
    customer_cookie = client.cookies.get("shopmate_customer_session")
    assert customer_cookie
    assert client.get("/v1/auth/admin/me").status_code == 401
    assert (
        client.get(
            "/v1/auth/admin/me",
            headers={"Authorization": f"Bearer {customer_cookie}"},
        ).status_code
        == 401
    )

    # Clear cookies, sign in as staff, verify staff token fails on /v1/auth/customer/me
    client.cookies.clear()
    _login_staff_with_real_totp(client, "superadmin@example.com")
    staff_cookie = client.cookies.get(STAFF_COOKIE_NAME)
    assert staff_cookie
    assert client.get("/v1/auth/customer/me").status_code == 401
    assert (
        client.get(
            "/v1/auth/customer/me",
            headers={"Authorization": f"Bearer {staff_cookie}"},
        ).status_code
        == 401
    )


def test_staff_two_step_mfa_flow(client: TestClient) -> None:
    step1 = client.post(
        "/v1/auth/admin/login",
        json={"email": "superadmin@example.com", "password": "AdminShopMate123!"},
    )
    assert step1.status_code == 200
    data1 = step1.json()
    assert data1["mfaRequired"] is True
    assert data1["challengeToken"]
    # Cookie must NOT be set before Step 2 verification
    assert STAFF_COOKIE_NAME not in client.cookies
    assert client.get("/v1/auth/admin/me").status_code == 401

    # Invalid challenge token fails cleanly
    bad_challenge = client.post(
        "/v1/auth/admin/mfa/verify",
        json={"challengeToken": "not.a.valid.jwt.token", "code": "123456"},
    )
    assert bad_challenge.status_code == 401

    # With dev bypass disabled, invalid TOTP code is rejected
    with SessionLocal() as db:
        staff = db.scalar(select(User).where(User.email == "superadmin@example.com"))
        assert staff is not None and staff.mfa_secret
        secret = staff.mfa_secret

    real_code = pyotp.TOTP(secret).now()
    wrong_code = "000000" if real_code != "000000" else "999999"
    original_bypass = settings.ALLOW_DEV_MFA_BYPASS
    settings.ALLOW_DEV_MFA_BYPASS = False
    try:
        rejected = client.post(
            "/v1/auth/admin/mfa/verify",
            json={"challengeToken": data1["challengeToken"], "code": wrong_code},
        )
        assert rejected.status_code == 401
    finally:
        settings.ALLOW_DEV_MFA_BYPASS = original_bypass

    # Valid pyotp code succeeds and issues HTTP-only staff cookie
    step2 = client.post(
        "/v1/auth/admin/mfa/verify",
        json={"challengeToken": data1["challengeToken"], "code": real_code},
    )
    assert step2.status_code == 200, step2.text
    payload = step2.json()
    assert payload["role"] == "super_admin"
    assert payload["mfaVerified"] is True
    assert "ai_prompts" in payload["permissions"]
    assert "mfaSecret" not in payload["user"]
    assert "passwordHash" not in payload["user"]
    assert STAFF_COOKIE_NAME in client.cookies

    me = client.get("/v1/auth/admin/me")
    assert me.status_code == 200
    assert me.json()["role"] == "super_admin"

    # Cleanup login audit log generated during test
    with SessionLocal() as db:
        db.execute(
            delete(AuditLog).where(
                AuditLog.action == "auth.staff.login",
                AuditLog.actor_id == payload["user"]["id"],
            )
        )
        db.commit()


def test_rbac_super_admin_gate_and_analyst_pii_masking(client: TestClient) -> None:
    with SessionLocal() as db:
        analyst = db.scalar(
            select(User)
            .where(User.staff_role == "analyst", User.status == UserStatus.ACTIVE)
            .order_by(User.id)
        )
        support = db.scalar(
            select(User)
            .where(User.staff_role == "support", User.status == UserStatus.ACTIVE)
            .order_by(User.id)
        )
        assert analyst is not None
        assert support is not None
        analyst_email = analyst.email
        support_email = support.email

    # Invited staff account is rejected with clean status string
    invited_res = client.post(
        "/v1/auth/admin/login",
        json={"email": "elena.morales@shopmate.com", "password": "AdminShopMate123!"},
    )
    assert invited_res.status_code == 403
    assert invited_res.json()["detail"] == "Staff account is invited."

    # super_admin passes -> 200
    _login_staff_with_real_totp(client, "superadmin@example.com")
    ok_res = client.get("/v1/auth/admin/rbac-check/super-admin")
    assert ok_res.status_code == 200
    assert ok_res.json()["role"] == "super_admin"

    # analyst denied -> 403
    client.cookies.clear()
    _login_staff_with_real_totp(client, analyst_email)
    analyst_res = client.get("/v1/auth/admin/rbac-check/super-admin")
    assert analyst_res.status_code == 403

    # support denied -> 403
    client.cookies.clear()
    _login_staff_with_real_totp(client, support_email)
    support_res = client.get("/v1/auth/admin/rbac-check/super-admin")
    assert support_res.status_code == 403

    # Cleanup login audit entries
    with SessionLocal() as db:
        db.execute(delete(AuditLog).where(AuditLog.action == "auth.staff.login"))
        db.commit()

    # Verify PII masking helper for analyst vs super_admin
    sample = {
        "customerEmail": "clara.vance@example.com",
        "phone": "(212) 555-0148",
        "shippingAddress": {
            "line1": "742 Evergreen Terrace",
            "line2": "Apt 4B",
            "city": "New York",
            "state": "NY",
        },
    }
    masked = mask_pii_for_role("analyst", sample)
    assert masked["customerEmail"] == "c***@example.com"
    assert masked["phone"] == "(***) ***-0148"
    assert masked["shippingAddress"]["line1"] == "[REDACTED STREET]"
    assert masked["shippingAddress"]["city"] == "New York"

    unmasked = mask_pii_for_role("super_admin", sample)
    assert unmasked["customerEmail"] == "clara.vance@example.com"
    assert unmasked["shippingAddress"]["line1"] == "742 Evergreen Terrace"
