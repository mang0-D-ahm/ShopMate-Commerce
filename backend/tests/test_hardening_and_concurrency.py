from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import threading
from uuid import uuid4

from fastapi.testclient import TestClient
import pyotp
import pytest
from sqlalchemy import delete, select

from app.core.config import settings
from app.core.database import SessionLocal
from app.core.rate_limit import reset_rate_limits
from app.core.security import (
    CUSTOMER_COOKIE_NAME,
    CUSTOMER_REFRESH_COOKIE_NAME,
    MFA_ENC_PREFIX,
    STAFF_REFRESH_COOKIE_NAME,
    create_customer_token,
    decrypt_mfa_secret,
    hash_token,
)
from app.main import app
from app.models.account import AuthActionToken, AuthSession, NotificationPreference, WishlistItem
from app.models.catalog import Brand, Category, Product, ProductVariant
from app.models.content import CmsPage
from app.models.enums import ProductStatus
from app.models.inventory import InventoryLevel, InventoryMovement, Warehouse
from app.models.orders import Cart, Order, ShippingMethod
from app.models.support import Review
from app.models.system import AuditLog
from app.models.users import User
import seed_all
from tests.conftest import CsrfTestClient


def _login_staff_totp(client: TestClient, role: str = "super_admin") -> tuple[str, str]:
    with SessionLocal() as db:
        staff = db.scalar(
            select(User)
            .where(User.staff_role == role, User.status == "active")
            .order_by(User.id.asc())
        )
        assert staff is not None and staff.mfa_secret
        email = staff.email
        plain_secret = decrypt_mfa_secret(staff.mfa_secret)
        assert plain_secret

    s1 = client.post(
        "/v1/auth/admin/login",
        json={"email": email, "password": "AdminShopMate123!"},
    )
    assert s1.status_code == 200, s1.text
    code = pyotp.TOTP(plain_secret).now()
    s2 = client.post(
        "/v1/auth/admin/mfa/verify",
        json={"challengeToken": s1.json()["challengeToken"], "code": code},
    )
    assert s2.status_code == 200, s2.text
    return email, s2.json()["user"]["id"]


def test_wishlist_notification_preferences_and_ccpa_export(
    client: CsrfTestClient,
) -> None:
    with SessionLocal() as db:
        product = db.scalar(
            select(Product).where(Product.status == ProductStatus.ACTIVE.value)
        )
        assert product is not None
        prod_id = product.id
        orig_pref = db.get(NotificationPreference, "cust-01")
        had_pref = orig_pref is not None

    try:
        login = client.post(
            "/v1/auth/customer/login",
            json={"email": "customer@example.com", "password": "ShopMateDemo123!"},
        )
        assert login.status_code == 200

        add1 = client.post(f"/v1/account/wishlist/{prod_id}")
        assert add1.status_code == 201, add1.text
        item_json = add1.json()
        assert item_json["productId"] == prod_id
        assert item_json["slug"]
        assert isinstance(item_json["priceCents"], int)
        assert isinstance(item_json["availableStock"], int)

        # Idempotent repeat add
        add2 = client.post(f"/v1/account/wishlist/{prod_id}")
        assert add2.status_code == 201
        assert len(client.get("/v1/account/wishlist").json()) == 1

        prefs = client.get("/v1/account/notification-preferences")
        assert prefs.status_code == 200
        assert prefs.json()["orderUpdates"] is True
        assert prefs.json()["marketingEmails"] is False

        upd = client.patch(
            "/v1/account/notification-preferences",
            json={"marketingEmails": True, "smsEnabled": True},
        )
        assert upd.status_code == 200
        assert upd.json()["marketingEmails"] is True
        assert upd.json()["smsEnabled"] is True

        export_res = client.get("/v1/account/privacy/export")
        assert export_res.status_code == 200
        export_json = export_res.json()
        assert len(export_json["wishlist"]) == 1
        assert export_json["wishlist"][0]["productId"] == prod_id
        assert export_json["notificationPreferences"]["marketingEmails"] is True

        rem = client.delete(f"/v1/account/wishlist/{prod_id}")
        assert rem.status_code == 200
        assert rem.json()["removed"] is True
        assert client.get("/v1/account/wishlist").json() == []
    finally:
        with SessionLocal() as db:
            db.execute(delete(WishlistItem).where(WishlistItem.user_id == "cust-01"))
            if not had_pref:
                db.execute(
                    delete(NotificationPreference).where(
                        NotificationPreference.user_id == "cust-01"
                    )
                )
            else:
                pref = db.get(NotificationPreference, "cust-01")
                if pref:
                    pref.marketing_emails = False
                    pref.sms_enabled = False
            db.commit()


def test_refresh_token_rotation_and_reuse_family_revocation(
    client: CsrfTestClient,
) -> None:
    try:
        # 1. Customer realm rotation & reuse family revocation
        login = client.post(
            "/v1/auth/customer/login",
            json={"email": "customer@example.com", "password": "ShopMateDemo123!"},
        )
        assert login.status_code == 200
        r1 = client.cookies.get(CUSTOMER_REFRESH_COOKIE_NAME)
        assert r1

        with SessionLocal() as db:
            row1 = db.scalar(
                select(AuthSession).where(AuthSession.refresh_token_hash == hash_token(r1))
            )
            assert row1 is not None
            family_id = row1.token_family_id

        rot = client.post("/v1/auth/customer/refresh")
        assert rot.status_code == 200, rot.text
        r2 = client.cookies.get(CUSTOMER_REFRESH_COOKIE_NAME)
        assert r2 and r2 != r1

        # Replaying old r1 must fail 401 AND revoke the whole token family (including r2)
        client.cookies.set(CUSTOMER_REFRESH_COOKIE_NAME, r1)
        reuse = client.post("/v1/auth/customer/refresh")
        assert reuse.status_code == 401

        with SessionLocal() as db:
            family_rows = db.scalars(
                select(AuthSession).where(AuthSession.token_family_id == family_id)
            ).all()
            assert len(family_rows) >= 2
            assert all(r.revoked_at is not None for r in family_rows)

        client.cookies.set(CUSTOMER_REFRESH_COOKIE_NAME, r2)
        blocked_r2 = client.post("/v1/auth/customer/refresh")
        assert blocked_r2.status_code == 401

        # 2. Admin realm rotation & logout revocation
        client.cookies.clear()
        _login_staff_totp(client, "super_admin")
        sr1 = client.cookies.get(STAFF_REFRESH_COOKIE_NAME)
        assert sr1

        srot = client.post("/v1/auth/admin/refresh")
        assert srot.status_code == 200, srot.text
        sr2 = client.cookies.get(STAFF_REFRESH_COOKIE_NAME)
        assert sr2 and sr2 != sr1

        # Replay sr1 -> revokes family
        client.cookies.set(STAFF_REFRESH_COOKIE_NAME, sr1)
        assert client.post("/v1/auth/admin/refresh").status_code == 401
        client.cookies.set(STAFF_REFRESH_COOKIE_NAME, sr2)
        assert client.post("/v1/auth/admin/refresh").status_code == 401

        # Fresh admin login then logout revokes session
        client.cookies.clear()
        reset_rate_limits()
        _login_staff_totp(client, "super_admin")
        sr3 = client.cookies.get(STAFF_REFRESH_COOKIE_NAME)
        assert sr3
        assert client.post("/v1/auth/admin/logout").status_code == 200
        with SessionLocal() as db:
            revoked = db.scalar(
                select(AuthSession).where(
                    AuthSession.refresh_token_hash == hash_token(sr3)
                )
            )
            assert revoked is not None and revoked.revoked_at is not None
    finally:
        with SessionLocal() as db:
            db.execute(delete(AuditLog).where(AuditLog.action == "auth.staff.login"))
            db.commit()


def test_forgot_reset_password_and_email_verification(
    client: CsrfTestClient,
) -> None:
    temp_email = f"reset-{uuid4().hex[:8]}@example.com"
    created_id: str | None = None

    try:
        reg = client.post(
            "/v1/auth/customer/register",
            json={
                "firstName": "Taylor",
                "lastName": "Swift",
                "email": temp_email,
                "password": "InitialPass123!",
            },
        )
        assert reg.status_code == 201
        created_id = reg.json()["user"]["id"]
        old_refresh = client.cookies.get(CUSTOMER_REFRESH_COOKIE_NAME)
        assert old_refresh

        # Anti-enumeration: unknown email still returns 200 without devToken
        unk = client.post(
            "/v1/auth/customer/forgot-password",
            json={"email": "nobody-unknown@example.com"},
        )
        assert unk.status_code == 200
        assert "devToken" not in unk.json()

        fp = client.post(
            "/v1/auth/customer/forgot-password",
            json={"email": temp_email},
        )
        assert fp.status_code == 200
        reset_tok = fp.json().get("devToken")
        assert reset_tok

        reset_res = client.post(
            "/v1/auth/customer/reset-password",
            json={"token": reset_tok, "newPassword": "BrandNewPass456!"},
        )
        assert reset_res.status_code == 200

        # Token is single-use
        assert (
            client.post(
                "/v1/auth/customer/reset-password",
                json={"token": reset_tok, "newPassword": "AnotherPass789!"},
            ).status_code
            == 400
        )

        # Previous refresh token was revoked upon password reset
        assert client.post("/v1/auth/customer/refresh").status_code == 401

        # Login with new password & verify email
        client.cookies.clear()
        login_new = client.post(
            "/v1/auth/customer/login",
            json={"email": temp_email, "password": "BrandNewPass456!"},
        )
        assert login_new.status_code == 200
        assert login_new.json()["user"]["emailVerifiedAt"] is None

        req_ver = client.post("/v1/auth/customer/request-verification")
        assert req_ver.status_code == 200
        ver_tok = req_ver.json()["devToken"]

        ver = client.post(
            "/v1/auth/customer/verify-email",
            json={"token": ver_tok},
        )
        assert ver.status_code == 200

        me = client.get("/v1/auth/customer/me")
        assert me.status_code == 200
        assert me.json()["user"]["emailVerifiedAt"] is not None
    finally:
        if created_id:
            with SessionLocal() as db:
                db.execute(delete(User).where(User.id == created_id))
                db.commit()


def test_login_lockout_and_rate_limiter(client: CsrfTestClient) -> None:
    temp_email = f"lockout-{uuid4().hex[:8]}@example.com"
    created_id: str | None = None

    try:
        reg = client.post(
            "/v1/auth/customer/register",
            json={
                "firstName": "Lock",
                "lastName": "Out",
                "email": temp_email,
                "password": "LockoutPass123!",
            },
        )
        assert reg.status_code == 201
        created_id = reg.json()["user"]["id"]
        client.cookies.clear()

        for _ in range(4):
            bad = client.post(
                "/v1/auth/customer/login",
                json={"email": temp_email, "password": "WrongPassword999!"},
            )
            assert bad.status_code == 401

        # 5th failure locks the account and returns 423 Locked
        fifth = client.post(
            "/v1/auth/customer/login",
            json={"email": temp_email, "password": "WrongPassword999!"},
        )
        assert fifth.status_code == 423
        assert "Retry-After" in fifth.headers

        with SessionLocal() as db:
            u = db.get(User, created_id)
            assert u is not None
            assert u.failed_login_attempts >= 5
            assert u.locked_until is not None and u.locked_until > datetime.now(timezone.utc)

        # Rate limiter test: reset buckets & trigger 429 + Retry-After on 6th call
        reset_rate_limits()
        for _ in range(5):
            r = client.post(
                "/v1/auth/customer/login",
                json={"email": "nonexistent@example.com", "password": "WrongPassword999!"},
            )
            assert r.status_code == 401
        sixth = client.post(
            "/v1/auth/customer/login",
            json={"email": "nonexistent@example.com", "password": "WrongPassword999!"},
        )
        assert sixth.status_code == 429
        assert "Retry-After" in sixth.headers
    finally:
        if created_id:
            with SessionLocal() as db:
                db.execute(delete(User).where(User.id == created_id))
                db.commit()


def test_double_submit_csrf_enforcement() -> None:
    try:
        with TestClient(app) as raw_client:
            csrf_res = raw_client.get("/v1/auth/csrf")
            assert csrf_res.status_code == 200
            assert csrf_res.json()["csrfToken"] == raw_client.cookies.get("csrf_token")

            login = raw_client.post(
                "/v1/auth/customer/login",
                json={"email": "customer@example.com", "password": "ShopMateDemo123!"},
            )
            assert login.status_code == 200
            csrf_tok = raw_client.cookies.get("csrf_token")
            assert csrf_tok

            # Cookie-authenticated POST/PATCH without X-CSRF-Token fails 403 Problem Details
            no_csrf = raw_client.patch(
                "/v1/account/notification-preferences",
                json={"marketingEmails": True},
            )
            assert no_csrf.status_code == 403
            assert "application/problem+json" in no_csrf.headers["content-type"]

            # With matching X-CSRF-Token header -> succeeds
            with_csrf = raw_client.patch(
                "/v1/account/notification-preferences",
                json={"marketingEmails": False},
                headers={"X-CSRF-Token": csrf_tok},
            )
            assert with_csrf.status_code == 200

            # Pure Bearer token without session cookies is exempt cleanly
            bearer_jwt = create_customer_token("cust-01", "customer@example.com")
            raw_client.cookies.clear()
            bearer_ok = raw_client.patch(
                "/v1/account/notification-preferences",
                json={"marketingEmails": False},
                headers={"Authorization": f"Bearer {bearer_jwt}"},
            )
            assert bearer_ok.status_code == 200
    finally:
        with SessionLocal() as db:
            pref = db.get(NotificationPreference, "cust-01")
            if pref:
                db.delete(pref)
                db.commit()


def test_encrypted_mfa_secret_and_pyotp_verification(
    client: CsrfTestClient,
) -> None:
    with SessionLocal() as db:
        admin = db.scalar(
            select(User).where(User.email == "superadmin@example.com")
        )
        assert admin is not None and admin.mfa_secret
        assert admin.mfa_secret.startswith(MFA_ENC_PREFIX)
        plain_secret = decrypt_mfa_secret(admin.mfa_secret)
        assert plain_secret and not plain_secret.startswith(MFA_ENC_PREFIX)

    orig_bypass = settings.ALLOW_DEV_MFA_BYPASS
    settings.ALLOW_DEV_MFA_BYPASS = False
    try:
        step1 = client.post(
            "/v1/auth/admin/login",
            json={"email": "superadmin@example.com", "password": "AdminShopMate123!"},
        )
        assert step1.status_code == 200
        code = pyotp.TOTP(plain_secret).now()
        step2 = client.post(
            "/v1/auth/admin/mfa/verify",
            json={"challengeToken": step1.json()["challengeToken"], "code": code},
        )
        assert step2.status_code == 200, step2.text
    finally:
        settings.ALLOW_DEV_MFA_BYPASS = orig_bypass
        with SessionLocal() as db:
            db.execute(delete(AuditLog).where(AuditLog.action == "auth.staff.login"))
            db.commit()


def test_html_sanitization_and_audit_log_diffs(client: CsrfTestClient) -> None:
    created_page_id: str | None = None
    try:
        _login_staff_totp(client, "super_admin")

        xss_slug = f"xss-sanitized-{uuid4().hex[:6]}"
        page_res = client.post(
            "/v1/admin/cms/pages",
            json={
                "slug": xss_slug,
                "title": "<script>evil()</script>Safe Title",
                "summary": "<b>Clean</b> Summary",
                "body": "<script>alert(1)</script><b>Safe</b>",
                "isPublished": True,
            },
        )
        assert page_res.status_code == 201, page_res.text
        created_page_id = page_res.json()["id"]
        assert page_res.json()["body"] == "<b>Safe</b>"
        assert "<script>" not in page_res.json()["title"]

        upd = client.patch(
            f"/v1/admin/cms/pages/{created_page_id}",
            json={"title": "Updated Safe Title"},
        )
        assert upd.status_code == 200

        with SessionLocal() as db:
            audit = db.scalar(
                select(AuditLog).where(
                    AuditLog.action == "cms.page.update",
                    AuditLog.entity_id == created_page_id,
                )
            )
            assert audit is not None
            assert audit.before_json is not None
            assert audit.after_json is not None
            assert audit.before_json["title"] == "Safe Title"
            assert audit.after_json["title"] == "Updated Safe Title"
            assert audit.ip_address is not None
    finally:
        with SessionLocal() as db:
            if created_page_id:
                db.execute(delete(CmsPage).where(CmsPage.id == created_page_id))
                db.execute(delete(AuditLog).where(AuditLog.entity_id == created_page_id))
            db.execute(delete(AuditLog).where(AuditLog.action == "auth.staff.login"))
            db.commit()


def test_rfc9457_problem_details_probes_and_cursor_pagination(
    client: CsrfTestClient,
) -> None:
    hz = client.get("/healthz")
    assert hz.status_code == 200
    assert hz.json() == {"status": "ok"}

    rz = client.get("/readyz")
    assert rz.status_code == 200
    assert rz.json() == {"status": "ready", "database": "ok"}

    vr = client.get("/version")
    assert vr.status_code == 200
    assert vr.json()["version"] == settings.APP_VERSION

    # 404 RFC 9457 Problem Details
    not_found = client.get("/v1/store/products/definitely-not-a-product-slug")
    assert not_found.status_code == 404
    assert "application/problem+json" in not_found.headers["content-type"]
    nf_body = not_found.json()
    for field in ("type", "title", "status", "detail", "instance"):
        assert field in nf_body

    # 422 RFC 9457 Validation Problem Details
    bad_val = client.post(
        "/v1/auth/customer/login",
        json={"email": "not-an-email", "password": "abc"},
    )
    assert bad_val.status_code == 422
    assert "application/problem+json" in bad_val.headers["content-type"]
    assert "errors" in bad_val.json()

    # Cursor pagination on /v1/store/products
    p1 = client.get("/v1/store/products", params={"limit": 3}).json()
    assert len(p1["items"]) == 3
    assert p1["nextCursor"]
    p2 = client.get(
        "/v1/store/products", params={"limit": 3, "cursor": p1["nextCursor"]}
    ).json()
    assert len(p2["items"]) >= 1
    assert {x["id"] for x in p1["items"]}.isdisjoint({x["id"] for x in p2["items"]})

    # Cursor pagination on /v1/admin/orders and /v1/admin/audit-logs
    try:
        _login_staff_totp(client, "super_admin")

        o1 = client.get("/v1/admin/orders", params={"limit": 2}).json()
        assert len(o1["items"]) == 2
        assert o1["nextCursor"]
        o2 = client.get(
            "/v1/admin/orders", params={"limit": 2, "cursor": o1["nextCursor"]}
        ).json()
        assert len(o2["items"]) >= 1
        assert {x["id"] for x in o1["items"]}.isdisjoint({x["id"] for x in o2["items"]})

        a1 = client.get("/v1/admin/audit-logs", params={"limit": 2}).json()
        assert len(a1["items"]) == 2
        assert a1["nextCursor"]
        a2 = client.get(
            "/v1/admin/audit-logs", params={"limit": 2, "cursor": a1["nextCursor"]}
        ).json()
        assert len(a2["items"]) >= 1
        assert {x["id"] for x in a1["items"]}.isdisjoint({x["id"] for x in a2["items"]})
    finally:
        with SessionLocal() as db:
            db.execute(delete(AuditLog).where(AuditLog.action == "auth.staff.login"))
            db.commit()


def test_concurrent_checkout_race_prevents_oversell() -> None:
    suffix = uuid4().hex[:8]
    test_prod_id = f"prod-race-{suffix}"
    test_var_id = f"var-race-{suffix}"
    test_lvl_id = f"lvl-race-{suffix}"
    guest_sids = [f"race-guest-{suffix}-{i}" for i in range(5)]
    idem_keys = [f"race-idem-{suffix}-{i}" for i in range(5)]

    with SessionLocal() as db:
        cat = db.scalar(select(Category))
        brand = db.scalar(select(Brand))
        wh = db.scalar(select(Warehouse).where(Warehouse.is_primary.is_(True)))
        ship = db.scalar(
            select(ShippingMethod).where(ShippingMethod.is_active.is_(True))
        )
        assert cat and brand and wh and ship
        shipping_method_id = ship.id

        now = datetime.now(timezone.utc)
        db.add(
            Product(
                id=test_prod_id,
                category_id=cat.id,
                brand_id=brand.id,
                slug=f"race-item-{suffix}",
                name="Concurrency Race Product",
                short_desc="Limited 2-unit test product",
                description="Race condition test item",
                status=ProductStatus.ACTIVE.value,
                created_at=now,
                updated_at=now,
            )
        )
        db.flush()
        db.add(
            ProductVariant(
                id=test_var_id,
                product_id=test_prod_id,
                sku=f"RACE-{suffix.upper()}",
                title="Default",
                price_cents=4500,
                weight_grams=400,
                is_default=True,
            )
        )
        db.flush()
        db.add(
            InventoryLevel(
                id=test_lvl_id,
                variant_id=test_var_id,
                warehouse_id=wh.id,
                on_hand=2,
                reserved=0,
                reorder_point=1,
                updated_at=now,
            )
        )
        db.commit()

    created_order_numbers: list[str] = []
    try:
        # Prepare 5 distinct guest carts each with qty=1
        with TestClient(app) as setup_client:
            for sid in guest_sids:
                setup_client.cookies.clear()
                add_res = setup_client.post(
                    "/v1/store/cart/items",
                    json={"variantId": test_var_id, "quantity": 1},
                    headers={"X-Cart-Session": sid},
                )
                assert add_res.status_code == 200, add_res.text

        barrier = threading.Barrier(5)

        def _worker(idx: int) -> tuple[int, str | None]:
            with TestClient(app) as worker_client:
                barrier.wait(timeout=10)
                res = worker_client.post(
                    "/v1/store/checkout",
                    json={
                        "idempotencyKey": idem_keys[idx],
                        "email": f"racer{idx}@example.com",
                        "shippingMethodId": shipping_method_id,
                        "shippingAddress": {
                            "fullName": f"Racer {idx}",
                            "line1": "240 Mercer St",
                            "city": "New York",
                            "state": "NY",
                            "postalCode": "10012",
                            "country": "US",
                            "phone": "(212) 555-0190",
                        },
                    },
                    headers={"X-Cart-Session": guest_sids[idx]},
                )
                order_num = (
                    res.json().get("orderNumber") if res.status_code == 201 else None
                )
                return res.status_code, order_num

        with ThreadPoolExecutor(max_workers=5) as pool:
            results = list(pool.map(_worker, range(5)))

        statuses = [code for code, _ in results]
        created_order_numbers = [num for _, num in results if num]

        assert statuses.count(201) == 2, f"Expected 2 wins, got {statuses}"
        assert statuses.count(409) == 3, f"Expected 3 conflicts, got {statuses}"

        with SessionLocal() as db:
            lvl = db.get(InventoryLevel, test_lvl_id)
            assert lvl is not None
            assert lvl.on_hand == 2
            assert lvl.reserved == 2
            assert lvl.reserved <= lvl.on_hand
    finally:
        with SessionLocal() as db:
            if created_order_numbers:
                db.execute(
                    delete(InventoryMovement).where(
                        InventoryMovement.reference_id.in_(created_order_numbers)
                    )
                )
                db.execute(
                    delete(Order).where(Order.order_number.in_(created_order_numbers))
                )
            db.execute(delete(Cart).where(Cart.session_id.in_(guest_sids)))
            db.execute(delete(InventoryLevel).where(InventoryLevel.id == test_lvl_id))
            db.execute(delete(Product).where(Product.id == test_prod_id))
            db.commit()


def test_seed_all_production_guard_refuses(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("APP_ENV", "production")
    with pytest.raises(SystemExit) as exc_info:
        seed_all.main(["--profile", "small", "--seed", "42"])
    assert exc_info.value.code == 1
