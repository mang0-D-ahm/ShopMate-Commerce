from __future__ import annotations

from collections.abc import Generator
from uuid import uuid4

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import delete, func, select

from app.core.database import SessionLocal
from app.main import app
from app.models.catalog import Product, ProductVariant
from app.models.enums import InventoryMovementType, ProductStatus
from app.models.inventory import InventoryLevel, InventoryMovement
from app.models.orders import Cart, Order, ShippingMethod
from app.models.support import Review


@pytest.fixture
def client() -> Generator[TestClient, None, None]:
    with TestClient(app) as c:
        yield c


def _find_in_stock_variant(min_stock: int = 5) -> tuple[str, str, int, int]:
    """Returns (product_slug, variant_id, price_cents, available_stock)."""
    with SessionLocal() as db:
        variants = db.scalars(
            select(ProductVariant)
            .join(Product, ProductVariant.product_id == Product.id)
            .where(Product.status == ProductStatus.ACTIVE.value)
        ).all()
        for v in variants:
            avail = (
                db.scalar(
                    select(
                        func.coalesce(
                            func.sum(InventoryLevel.on_hand - InventoryLevel.reserved),
                            0,
                        )
                    ).where(InventoryLevel.variant_id == v.id)
                )
                or 0
            )
            if int(avail) >= min_stock:
                return v.product.slug, v.id, v.price_cents, int(avail)
    raise AssertionError("No seeded active variant met minimum stock threshold.")


def test_catalog_filtering_active_only_and_live_stock(client: TestClient) -> None:
    cats = client.get("/v1/store/categories")
    assert cats.status_code == 200
    cat_list = cats.json()
    assert len(cat_list) >= 10
    electronics = next((c for c in cat_list if c["slug"] == "electronics"), None)
    assert electronics is not None
    assert electronics["activeProductCount"] > 0

    brands = client.get("/v1/store/brands")
    assert brands.status_code == 200
    assert len(brands.json()) >= 5

    # Active products filter + category rollup + sort
    res = client.get(
        "/v1/store/products",
        params={"category": "electronics", "in_stock": True, "sort": "price_asc"},
    )
    assert res.status_code == 200, res.text
    payload = res.json()
    assert payload["total"] > 0
    prices = [item["minPriceCents"] for item in payload["items"]]
    assert prices == sorted(prices)
    assert all(item["status"] == "active" for item in payload["items"])
    assert all(item["totalAvailableStock"] > 0 for item in payload["items"])

    # Verify draft/archived products are strictly excluded from list & detail
    draft_id = f"prod-draft-{uuid4().hex[:8]}"
    draft_slug = f"hidden-draft-{uuid4().hex[:8]}"
    with SessionLocal() as db:
        first_cat = cat_list[0]["id"]
        first_brand = brands.json()[0]["id"]
        db.add(
            Product(
                id=draft_id,
                category_id=first_cat,
                brand_id=first_brand,
                slug=draft_slug,
                name="Hidden Draft Prototype",
                short_desc="Should stay hidden",
                description="Draft item",
                status=ProductStatus.DRAFT.value,
            )
        )
        db.commit()

    try:
        draft_search = client.get("/v1/store/products", params={"q": draft_slug})
        assert draft_search.status_code == 200
        assert draft_search.json()["total"] == 0
        assert client.get(f"/v1/store/products/{draft_slug}").status_code == 404
    finally:
        with SessionLocal() as db:
            db.execute(delete(Product).where(Product.id == draft_id))
            db.commit()

    # Detail route includes live variant availableStock + only approved reviews
    prod_slug, variant_id, _, db_stock = _find_in_stock_variant(min_stock=2)
    detail = client.get(f"/v1/store/products/{prod_slug}")
    assert detail.status_code == 200
    detail_json = detail.json()
    matched_var = next(v for v in detail_json["variants"] if v["id"] == variant_id)
    assert matched_var["availableStock"] == db_stock

    with SessionLocal() as db:
        approved_count = (
            db.scalar(
                select(func.count())
                .select_from(Review)
                .where(
                    Review.product_id == detail_json["id"],
                    Review.status == "approved",
                )
            )
            or 0
        )
    assert len(detail_json["reviews"]) == approved_count


def test_cms_and_shipping_endpoints(client: TestClient) -> None:
    ship = client.get("/v1/store/shipping-methods")
    assert ship.status_code == 200
    methods = ship.json()
    assert len(methods) >= 3
    ship_prices = [m["priceCents"] for m in methods]
    assert ship_prices == sorted(ship_prices)

    banners = client.get("/v1/store/cms/banners")
    assert banners.status_code == 200
    assert len(banners.json()) >= 1

    returns_page = client.get("/v1/store/cms/pages/returns")
    assert returns_page.status_code == 200
    assert returns_page.json()["slug"] == "returns"
    assert client.get("/v1/store/cms/pages/nonexistent-cms-page").status_code == 404

    faqs = client.get("/v1/store/cms/faqs", params={"category": "Returns"})
    assert faqs.status_code == 200
    faq_items = faqs.json()
    assert len(faq_items) >= 1
    assert all(f["category"].lower() == "returns" for f in faq_items)


def test_guest_cart_stock_limits_and_customer_merge(client: TestClient) -> None:
    _, variant_id, price_cents, available = _find_in_stock_variant(min_stock=4)

    try:
        # Initially empty
        empty = client.get("/v1/store/cart/")
        assert empty.status_code == 200
        assert empty.json()["itemCount"] == 0

        # Add item -> creates guest cookie + calculates cents cleanly
        add = client.post(
            "/v1/store/cart/items",
            json={"variantId": variant_id, "quantity": 2},
        )
        assert add.status_code == 200, add.text
        cart_data = add.json()
        assert cart_data["itemCount"] == 2
        assert cart_data["subtotalCents"] == price_cents * 2
        guest_sid = client.cookies.get("shopmate_guest_cart_id")
        assert guest_sid

        # Exceeding available stock returns 409 Conflict
        too_many = client.post(
            "/v1/store/cart/items",
            json={"variantId": variant_id, "quantity": available + 5},
        )
        assert too_many.status_code == 409
        assert too_many.json()["detail"]["availableStock"] == available

        # Update quantity -> 3, then 0 deletes
        upd = client.patch(
            f"/v1/store/cart/items/{variant_id}",
            json={"quantity": 3},
        )
        assert upd.status_code == 200
        assert upd.json()["itemCount"] == 3

        rem = client.patch(
            f"/v1/store/cart/items/{variant_id}",
            json={"quantity": 0},
        )
        assert rem.status_code == 200
        assert rem.json()["itemCount"] == 0

        # Add 2 units as guest, sign in as demo customer, and merge into customer cart
        assert (
            client.post(
                "/v1/store/cart/items",
                json={"variantId": variant_id, "quantity": 2},
            ).status_code
            == 200
        )

        login = client.post(
            "/v1/auth/customer/login",
            json={"email": "customer@example.com", "password": "ShopMateDemo123!"},
        )
        assert login.status_code == 200

        merged = client.post(
            "/v1/store/cart/merge",
            json={"items": [{"variantId": variant_id, "quantity": available + 10}]},
        )
        assert merged.status_code == 200, merged.text
        merged_json = merged.json()
        # Capped cleanly at live available stock
        merged_item = next(
            i for i in merged_json["items"] if i["variantId"] == variant_id
        )
        assert merged_item["quantity"] == available

        # Guest cart row was removed from PostgreSQL
        with SessionLocal() as db:
            remaining_guest = db.scalar(
                select(Cart).where(Cart.session_id == guest_sid, Cart.user_id.is_(None))
            )
            assert remaining_guest is None
    finally:
        with SessionLocal() as db:
            db.execute(delete(Cart).where(Cart.user_id == "cust-01"))
            db.commit()


def test_atomic_checkout_inventory_reservation_and_idempotency(
    client: TestClient,
) -> None:
    _, variant_id, unit_price, available = _find_in_stock_variant(min_stock=4)
    assert available >= 4
    buy_qty = 2

    with SessionLocal() as db:
        before_levels = {
            lvl.id: lvl.reserved
            for lvl in db.scalars(
                select(InventoryLevel).where(InventoryLevel.variant_id == variant_id)
            ).all()
        }
        ship_method = db.scalar(
            select(ShippingMethod)
            .where(ShippingMethod.is_active.is_(True))
            .order_by(ShippingMethod.price_cents.asc())
        )
        assert ship_method is not None
        shipping_method_id = ship_method.id
        shipping_price_cents = ship_method.price_cents

    created_order_id: str | None = None
    created_order_number: str | None = None

    try:
        # Populate guest cart
        assert (
            client.post(
                "/v1/store/cart/items",
                json={"variantId": variant_id, "quantity": buy_qty},
            ).status_code
            == 200
        )

        idem_key = f"idem-{uuid4().hex}"
        checkout_body = {
            "idempotencyKey": idem_key,
            "email": "guest.checkout@example.com",
            "shippingMethodId": shipping_method_id,
            "shippingAddress": {
                "fullName": "Jordan Rivers",
                "line1": "240 Mercer St",
                "city": "New York",
                "state": "ny",
                "postalCode": "10012",
                "country": "US",
                "phone": "(212) 555-0188",
            },
        }

        res1 = client.post("/v1/store/checkout", json=checkout_body)
        assert res1.status_code == 201, res1.text
        order_data = res1.json()
        created_order_id = order_data["id"]
        created_order_number = order_data["orderNumber"]

        assert order_data["orderNumber"].startswith("SM-")
        assert order_data["status"] == "confirmed"
        assert order_data["paymentStatus"] == "paid"
        assert order_data["subtotalCents"] == unit_price * buy_qty
        assert order_data["shippingCents"] == shipping_price_cents
        assert (
            order_data["totalCents"]
            == unit_price * buy_qty + shipping_price_cents
        )
        assert order_data["shippingAddressSnapshot"]["state"] == "NY"

        # Cart was cleared atomically
        after_cart = client.get("/v1/store/cart/")
        assert after_cart.status_code == 200
        assert after_cart.json()["itemCount"] == 0

        # Inventory reservation + movement persisted in PostgreSQL
        with SessionLocal() as db:
            after_levels = {
                lvl.id: lvl.reserved
                for lvl in db.scalars(
                    select(InventoryLevel).where(
                        InventoryLevel.variant_id == variant_id
                    )
                ).all()
            }
            reserved_delta = sum(after_levels.values()) - sum(before_levels.values())
            assert reserved_delta == buy_qty

            movs = db.scalars(
                select(InventoryMovement).where(
                    InventoryMovement.reference_id == created_order_number,
                    InventoryMovement.type == InventoryMovementType.RESERVE.value,
                )
            ).all()
            assert len(movs) >= 1
            assert sum(-m.quantity_delta for m in movs) == buy_qty

        # Replay with same idempotencyKey -> 200 OK, exact same order, NO double reserve
        res2 = client.post("/v1/store/checkout", json=checkout_body)
        assert res2.status_code == 200, res2.text
        assert res2.json()["id"] == created_order_id
        assert res2.json()["orderNumber"] == created_order_number

        with SessionLocal() as db:
            replay_total_reserved = sum(
                lvl.reserved
                for lvl in db.scalars(
                    select(InventoryLevel).where(
                        InventoryLevel.variant_id == variant_id
                    )
                ).all()
            )
            assert replay_total_reserved - sum(before_levels.values()) == buy_qty
    finally:
        guest_sid = client.cookies.get("shopmate_guest_cart_id")
        with SessionLocal() as db:
            if created_order_number:
                db.execute(
                    delete(InventoryMovement).where(
                        InventoryMovement.reference_id == created_order_number
                    )
                )
            if created_order_id:
                db.execute(delete(Order).where(Order.id == created_order_id))
            for lvl_id, orig_reserved in before_levels.items():
                lvl = db.get(InventoryLevel, lvl_id)
                if lvl:
                    lvl.reserved = orig_reserved
            if guest_sid:
                db.execute(delete(Cart).where(Cart.session_id == guest_sid))
            db.commit()


def test_checkout_insufficient_stock_rolls_back_cleanly(client: TestClient) -> None:
    _, variant_id, _, _ = _find_in_stock_variant(min_stock=3)

    with SessionLocal() as db:
        before_levels = {
            lvl.id: lvl.reserved
            for lvl in db.scalars(
                select(InventoryLevel).where(InventoryLevel.variant_id == variant_id)
            ).all()
        }
        ship_method = db.scalar(
            select(ShippingMethod).where(ShippingMethod.is_active.is_(True))
        )
        assert ship_method is not None
        shipping_method_id = ship_method.id

    try:
        # Add 2 units while stock is available
        assert (
            client.post(
                "/v1/store/cart/items",
                json={"variantId": variant_id, "quantity": 2},
            ).status_code
            == 200
        )

        # Simulate concurrent depletion so on_hand - reserved < 2 before checkout
        with SessionLocal() as db:
            levels = db.scalars(
                select(InventoryLevel).where(InventoryLevel.variant_id == variant_id)
            ).all()
            for lvl in levels:
                lvl.reserved = lvl.on_hand
            db.commit()

        depleted_snapshot = {}
        with SessionLocal() as db:
            depleted_snapshot = {
                lvl.id: lvl.reserved
                for lvl in db.scalars(
                    select(InventoryLevel).where(
                        InventoryLevel.variant_id == variant_id
                    )
                ).all()
            }

        fail_res = client.post(
            "/v1/store/checkout",
            json={
                "idempotencyKey": f"idem-fail-{uuid4().hex}",
                "email": "short.stock@example.com",
                "shippingMethodId": shipping_method_id,
                "shippingAddress": {
                    "fullName": "Sam Taylor",
                    "line1": "100 Congress Ave",
                    "city": "Austin",
                    "state": "TX",
                    "postalCode": "78701",
                    "country": "US",
                    "phone": "(512) 555-0144",
                },
            },
        )
        assert fail_res.status_code == 409
        assert fail_res.json()["detail"]["code"] == "INSUFFICIENT_STOCK"

        # Reserved quantities remain completely unchanged after rollback
        with SessionLocal() as db:
            after_fail = {
                lvl.id: lvl.reserved
                for lvl in db.scalars(
                    select(InventoryLevel).where(
                        InventoryLevel.variant_id == variant_id
                    )
                ).all()
            }
            assert after_fail == depleted_snapshot
    finally:
        guest_sid = client.cookies.get("shopmate_guest_cart_id")
        with SessionLocal() as db:
            for lvl_id, orig_reserved in before_levels.items():
                lvl = db.get(InventoryLevel, lvl_id)
                if lvl:
                    lvl.reserved = orig_reserved
            if guest_sid:
                db.execute(delete(Cart).where(Cart.session_id == guest_sid))
            db.commit()


def test_public_order_tracking_privacy(client: TestClient) -> None:
    ok_res = client.post(
        "/v1/store/track",
        json={"orderNumber": "sm-100245", "email": "CUSTOMER@EXAMPLE.COM"},
    )
    assert ok_res.status_code == 200, ok_res.text
    body = ok_res.json()
    assert body["orderNumber"] == "SM-100245"
    assert len(body["items"]) >= 1
    assert len(body["statusHistory"]) >= 1
    # Strictly omit internalNotes and private account metadata
    assert "internalNotes" not in body
    assert "customerId" not in body
    assert "customerEmail" not in body

    bad_email = client.post(
        "/v1/store/track",
        json={"orderNumber": "SM-100245", "email": "intruder@example.com"},
    )
    assert bad_email.status_code == 404
