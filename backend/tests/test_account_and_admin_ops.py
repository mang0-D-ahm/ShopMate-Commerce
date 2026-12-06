from __future__ import annotations

from collections.abc import Generator
from datetime import datetime, timezone
from uuid import uuid4

from fastapi.testclient import TestClient
import pyotp
import pytest
from sqlalchemy import delete, func, select

from app.core.database import SessionLocal
from app.main import app
from app.models.catalog import Brand, Category, Product, ProductVariant
from app.models.enums import InventoryMovementType, OrderStatus, ProductStatus
from app.models.inventory import InventoryLevel, InventoryMovement, Warehouse
from app.models.orders import Cart, Order, OrderItem, ShippingMethod
from app.models.returns import ReturnRequest
from app.models.support import SupportTicket, TicketMessage
from app.models.system import AuditLog
from app.models.users import Address, User


@pytest.fixture
def client() -> Generator[TestClient, None, None]:
    with TestClient(app) as c:
        yield c


def _login_customer(
    client: TestClient, email: str = "customer@example.com"
) -> None:
    res = client.post(
        "/v1/auth/customer/login",
        json={"email": email, "password": "ShopMateDemo123!"},
    )
    assert res.status_code == 200, res.text


def _login_staff_role(client: TestClient, role: str) -> str:
    with SessionLocal() as db:
        staff = db.scalar(
            select(User)
            .where(User.staff_role == role, User.status == "active")
            .order_by(User.id.asc())
        )
        assert staff is not None and staff.mfa_secret
        email = staff.email
        secret = staff.mfa_secret

    step1 = client.post(
        "/v1/auth/admin/login",
        json={"email": email, "password": "AdminShopMate123!"},
    )
    assert step1.status_code == 200, step1.text
    code = pyotp.TOTP(secret).now()
    step2 = client.post(
        "/v1/auth/admin/mfa/verify",
        json={"challengeToken": step1.json()["challengeToken"], "code": code},
    )
    assert step2.status_code == 200, step2.text
    return email


def _find_variant_with_stock(min_stock: int = 5) -> tuple[str, str, int]:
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
                return v.id, v.product_id, v.price_cents
    raise AssertionError("No active variant found with required stock.")


def test_customer_portal_isolation_addresses_cancel_and_ccpa(
    client: TestClient,
) -> None:
    variant_id, _, _ = _find_variant_with_stock(min_stock=4)
    with SessionLocal() as db:
        before_reserved = {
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

        other_order = db.scalar(
            select(Order).where(Order.customer_id != "cust-01")
        )
        assert other_order is not None
        foreign_order_no = other_order.order_number

        cust_ticket = db.scalar(
            select(SupportTicket).where(SupportTicket.customer_id == "cust-01")
        )
        assert cust_ticket is not None
        cust_ticket_id = cust_ticket.id

    created_addr_id: str | None = None
    created_order_id: str | None = None
    created_order_no: str | None = None
    temp_internal_msg_id = f"tm-test-int-{uuid4().hex[:8]}"

    try:
        # Inject internal staff note temporarily to assert customer cannot see it
        with SessionLocal() as db:
            db.add(
                TicketMessage(
                    id=temp_internal_msg_id,
                    ticket_id=cust_ticket_id,
                    sender_id="staff-06",
                    sender_name="Hannah Kim",
                    sender_type="staff",
                    body="TOP SECRET INTERNAL ESCALATION NOTE",
                    is_internal_note=True,
                    created_at=datetime.now(timezone.utc),
                )
            )
            db.commit()

        _login_customer(client, "customer@example.com")

        # Cannot read or cancel another customer's order
        assert (
            client.get(f"/v1/account/orders/{foreign_order_no}").status_code == 404
        )
        assert (
            client.post(
                f"/v1/account/orders/{foreign_order_no}/cancel",
                json={"reason": "Trying foreign cancel"},
            ).status_code
            == 404
        )

        # Internal staff notes are stripped from customer ticket response
        tkt_res = client.get(f"/v1/account/tickets/{cust_ticket_id}")
        assert tkt_res.status_code == 200
        bodies = [m["body"] for m in tkt_res.json()["messages"]]
        assert "TOP SECRET INTERNAL ESCALATION NOTE" not in bodies

        # Address Book default switching
        addr_res = client.post(
            "/v1/account/addresses",
            json={
                "label": "Test Studio",
                "fullName": "Clara Vance",
                "line1": "88 Crosby St",
                "city": "New York",
                "state": "NY",
                "postalCode": "10012",
                "country": "US",
                "phone": "(212) 555-0177",
                "isDefault": True,
            },
        )
        assert addr_res.status_code == 201, addr_res.text
        created_addr_id = addr_res.json()["id"]
        all_addrs = client.get("/v1/account/addresses").json()
        defaults = [a for a in all_addrs if a["isDefault"]]
        assert len(defaults) == 1
        assert defaults[0]["id"] == created_addr_id

        # Place customer order then self-cancel and confirm reserved stock release
        assert (
            client.post(
                "/v1/store/cart/items",
                json={"variantId": variant_id, "quantity": 2},
            ).status_code
            == 200
        )
        chk = client.post(
            "/v1/store/checkout",
            json={
                "idempotencyKey": f"idem-cust-cancel-{uuid4().hex}",
                "email": "customer@example.com",
                "shippingMethodId": shipping_method_id,
                "shippingAddress": {
                    "fullName": "Clara Vance",
                    "line1": "88 Crosby St",
                    "city": "New York",
                    "state": "NY",
                    "postalCode": "10012",
                    "country": "US",
                    "phone": "(212) 555-0177",
                },
            },
        )
        assert chk.status_code == 201
        created_order_id = chk.json()["id"]
        created_order_no = chk.json()["orderNumber"]

        cancel_res = client.post(
            f"/v1/account/orders/{created_order_no}/cancel",
            json={"reason": "Ordered wrong color"},
        )
        assert cancel_res.status_code == 200, cancel_res.text
        assert cancel_res.json()["status"] == "cancelled"

        with SessionLocal() as db:
            after_reserved = {
                lvl.id: lvl.reserved
                for lvl in db.scalars(
                    select(InventoryLevel).where(
                        InventoryLevel.variant_id == variant_id
                    )
                ).all()
            }
            assert after_reserved == before_reserved

            release_mov = db.scalar(
                select(InventoryMovement).where(
                    InventoryMovement.reference_id == created_order_no,
                    InventoryMovement.type == InventoryMovementType.RELEASE.value,
                )
            )
            assert release_mov is not None

        # CCPA Export includes profile, orders, addresses, tickets (without internal note)
        export_res = client.get("/v1/account/privacy/export")
        assert export_res.status_code == 200
        export_json = export_res.json()
        assert export_json["profile"]["email"] == "customer@example.com"
        assert len(export_json["orders"]) >= 1
        assert "TOP SECRET INTERNAL ESCALATION NOTE" not in str(export_json["tickets"])
    finally:
        with SessionLocal() as db:
            db.execute(
                delete(TicketMessage).where(TicketMessage.id == temp_internal_msg_id)
            )
            if created_order_no:
                db.execute(
                    delete(InventoryMovement).where(
                        InventoryMovement.reference_id == created_order_no
                    )
                )
            if created_order_id:
                db.execute(delete(Order).where(Order.id == created_order_id))
            if created_addr_id:
                db.execute(delete(Address).where(Address.id == created_addr_id))
            for lvl_id, orig_res in before_reserved.items():
                lvl = db.get(InventoryLevel, lvl_id)
                if lvl:
                    lvl.reserved = orig_res
            db.execute(delete(Cart).where(Cart.user_id == "cust-01"))
            db.commit()


def test_admin_catalog_crud_rbac_and_delete_guard(client: TestClient) -> None:
    created_cat_id: str | None = None
    created_prod_id: str | None = None

    with SessionLocal() as db:
        brand = db.scalar(select(Brand))
        assert brand is not None
        brand_id = brand.id

    try:
        # Analyst is read-only -> 403 on write endpoints
        _login_staff_role(client, "analyst")
        deny = client.post(
            "/v1/admin/categories",
            json={
                "slug": f"analyst-fail-{uuid4().hex[:6]}",
                "name": "Analyst Fail",
            },
        )
        assert deny.status_code == 403

        # Catalog role succeeds on Category & Product CRUD + delete guard
        client.cookies.clear()
        _login_staff_role(client, "catalog")

        # Existing parent category with children/products cannot be deleted
        assert client.delete("/v1/admin/categories/cat-electronics").status_code == 409

        cat_res = client.post(
            "/v1/admin/categories",
            json={
                "slug": f"test-cat-{uuid4().hex[:6]}",
                "name": "Temp Test Category",
                "description": "Created by pytest",
            },
        )
        assert cat_res.status_code == 201, cat_res.text
        created_cat_id = cat_res.json()["id"]

        prod_res = client.post(
            "/v1/admin/products",
            json={
                "categoryId": created_cat_id,
                "brandId": brand_id,
                "slug": f"temp-prod-{uuid4().hex[:6]}",
                "name": "Temp Admin Product",
                "status": "draft",
                "variants": [
                    {
                        "sku": f"TMP-{uuid4().hex[:6].upper()}",
                        "title": "Standard",
                        "priceCents": 4999,
                        "weightGrams": 350,
                        "isDefault": True,
                    }
                ],
            },
        )
        assert prod_res.status_code == 201, prod_res.text
        created_prod_id = prod_res.json()["id"]

        # Deleting category while assigned product exists returns 409
        assert client.delete(f"/v1/admin/categories/{created_cat_id}").status_code == 409
    finally:
        with SessionLocal() as db:
            if created_prod_id:
                db.execute(delete(Product).where(Product.id == created_prod_id))
            if created_cat_id:
                db.execute(delete(Category).where(Category.id == created_cat_id))
            db.execute(delete(AuditLog).where(AuditLog.action.in_(["auth.staff.login", "category.create", "product.create"])))
            db.commit()


def test_admin_inventory_adjustment_guard_and_transfer(client: TestClient) -> None:
    transfer_ref: str | None = None
    with SessionLocal() as db:
        warehouses = db.scalars(select(Warehouse).order_by(Warehouse.code.asc())).all()
        assert len(warehouses) >= 2
        from_wh, to_wh = warehouses[0], warehouses[1]

        src_lvl = db.scalar(
            select(InventoryLevel).where(
                InventoryLevel.warehouse_id == from_wh.id,
                (InventoryLevel.on_hand - InventoryLevel.reserved) >= 5,
            )
        )
        assert src_lvl is not None
        variant_id = src_lvl.variant_id
        orig_src_on_hand = src_lvl.on_hand
        orig_src_reserved = src_lvl.reserved

        dest_lvl = db.scalar(
            select(InventoryLevel).where(
                InventoryLevel.warehouse_id == to_wh.id,
                InventoryLevel.variant_id == variant_id,
            )
        )
        dest_existed = dest_lvl is not None
        orig_dest_on_hand = dest_lvl.on_hand if dest_lvl else 0

    try:
        _login_staff_role(client, "inventory")

        # Ensure src has reserved >= 1 temporarily or attempt dropping below 0 / reserved
        bad_adj = client.post(
            "/v1/admin/inventory/adjust",
            json={
                "variantId": variant_id,
                "warehouseId": from_wh.id,
                "quantityDelta": -(orig_src_on_hand + 1),
                "movementType": "adjust",
                "reason": "Impossible drop below 0/reserved",
            },
        )
        assert bad_adj.status_code == 409

        if orig_src_reserved > 0:
            below_reserved = client.post(
                "/v1/admin/inventory/adjust",
                json={
                    "variantId": variant_id,
                    "warehouseId": from_wh.id,
                    "quantityDelta": -(orig_src_on_hand - orig_src_reserved + 1),
                    "movementType": "adjust",
                    "reason": "Impossible drop below reserved",
                },
            )
            assert below_reserved.status_code == 409

        # Atomic transfer produces paired transfer_out / transfer_in movements
        trf = client.post(
            "/v1/admin/inventory/transfer",
            json={
                "variantId": variant_id,
                "fromWarehouseId": from_wh.id,
                "toWarehouseId": to_wh.id,
                "quantity": 2,
                "reason": "Rebalance regional hub",
            },
        )
        assert trf.status_code == 200, trf.text
        transfer_ref = trf.json()["transferReference"]

        with SessionLocal() as db:
            movs = db.scalars(
                select(InventoryMovement).where(
                    InventoryMovement.reference_id == transfer_ref
                )
            ).all()
            types = {m.type: m.quantity_delta for m in movs}
            assert types[InventoryMovementType.TRANSFER_OUT.value] == -2
            assert types[InventoryMovementType.TRANSFER_IN.value] == 2
    finally:
        with SessionLocal() as db:
            if transfer_ref:
                db.execute(
                    delete(InventoryMovement).where(
                        InventoryMovement.reference_id == transfer_ref
                    )
                )
            s = db.scalar(
                select(InventoryLevel).where(
                    InventoryLevel.variant_id == variant_id,
                    InventoryLevel.warehouse_id == from_wh.id,
                )
            )
            if s:
                s.on_hand = orig_src_on_hand
                s.reserved = orig_src_reserved
            d = db.scalar(
                select(InventoryLevel).where(
                    InventoryLevel.variant_id == variant_id,
                    InventoryLevel.warehouse_id == to_wh.id,
                )
            )
            if d:
                if dest_existed:
                    d.on_hand = orig_dest_on_hand
                else:
                    db.delete(d)
            db.execute(
                delete(AuditLog).where(
                    AuditLog.action.in_(["auth.staff.login", "inventory.transfer"])
                )
            )
            db.commit()


def test_admin_orders_commit_and_partial_to_full_shipments(
    client: TestClient,
) -> None:
    variant_id, _, _ = _find_variant_with_stock(min_stock=4)
    with SessionLocal() as db:
        before_levels = {
            lvl.id: (lvl.on_hand, lvl.reserved)
            for lvl in db.scalars(
                select(InventoryLevel).where(InventoryLevel.variant_id == variant_id)
            ).all()
        }
        ship_method = db.scalar(
            select(ShippingMethod).where(ShippingMethod.is_active.is_(True))
        )
        warehouse = db.scalar(
            select(Warehouse).where(Warehouse.is_primary.is_(True))
        )
        assert ship_method is not None and warehouse is not None
        shipping_method_id = ship_method.id
        warehouse_id = warehouse.id

    order_id: str | None = None
    order_number: str | None = None

    try:
        _login_customer(client, "customer@example.com")
        assert (
            client.post(
                "/v1/store/cart/items",
                json={"variantId": variant_id, "quantity": 2},
            ).status_code
            == 200
        )
        chk = client.post(
            "/v1/store/checkout",
            json={
                "idempotencyKey": f"idem-ops-{uuid4().hex}",
                "email": "customer@example.com",
                "shippingMethodId": shipping_method_id,
                "shippingAddress": {
                    "fullName": "Clara Vance",
                    "line1": "240 Mercer St",
                    "city": "New York",
                    "state": "NY",
                    "postalCode": "10012",
                    "country": "US",
                    "phone": "(212) 555-0148",
                },
            },
        )
        assert chk.status_code == 201
        order_id = chk.json()["id"]
        order_number = chk.json()["orderNumber"]

        client.cookies.clear()
        _login_staff_role(client, "fulfillment")

        # Illegal transition confirmed -> delivered returns 409
        bad_trans = client.post(
            f"/v1/admin/orders/{order_number}/transition",
            json={"status": "delivered"},
        )
        assert bad_trans.status_code == 409

        # Transition confirmed -> processing commits reserved stock
        proc = client.post(
            f"/v1/admin/orders/{order_number}/transition",
            json={"status": "processing", "note": "Picking started"},
        )
        assert proc.status_code == 200, proc.text
        assert proc.json()["status"] == "processing"

        with SessionLocal() as db:
            commit_movs = db.scalars(
                select(InventoryMovement).where(
                    InventoryMovement.reference_id == order_number,
                    InventoryMovement.type == InventoryMovementType.COMMIT.value,
                )
            ).all()
            assert sum(-m.quantity_delta for m in commit_movs) == 2

        # Partial shipment (1 of 2)
        shp1 = client.post(
            f"/v1/admin/orders/{order_number}/shipments",
            json={
                "warehouseId": warehouse_id,
                "carrier": "UPS",
                "items": [{"variantId": variant_id, "quantity": 1}],
            },
        )
        assert shp1.status_code == 201, shp1.text
        shp1_id = shp1.json()["id"]

        mid_order = client.get(f"/v1/admin/orders/{order_number}").json()
        assert mid_order["status"] == "partially_shipped"
        assert mid_order["fulfillmentStatus"] == "partially_fulfilled"

        # Ship remaining 1 of 2
        shp2 = client.post(
            f"/v1/admin/orders/{order_number}/shipments",
            json={
                "warehouseId": warehouse_id,
                "carrier": "USPS",
                "items": [{"variantId": variant_id, "quantity": 1}],
            },
        )
        assert shp2.status_code == 201, shp2.text
        shp2_id = shp2.json()["id"]

        full_order = client.get(f"/v1/admin/orders/{order_number}").json()
        assert full_order["status"] == "shipped"
        assert full_order["fulfillmentStatus"] == "fulfilled"

        # Mark both shipments delivered -> auto-transitions order to delivered
        assert (
            client.post(
                f"/v1/admin/shipments/{shp1_id}/events",
                json={
                    "status": "delivered",
                    "location": "New York, NY",
                    "description": "Delivered box 1",
                },
            ).status_code
            == 200
        )
        assert (
            client.post(
                f"/v1/admin/shipments/{shp2_id}/events",
                json={
                    "status": "delivered",
                    "location": "New York, NY",
                    "description": "Delivered box 2",
                },
            ).status_code
            == 200
        )

        final_order = client.get(f"/v1/admin/orders/{order_number}").json()
        assert final_order["status"] == "delivered"
    finally:
        with SessionLocal() as db:
            if order_number:
                db.execute(
                    delete(InventoryMovement).where(
                        InventoryMovement.reference_id == order_number
                    )
                )
            if order_id:
                db.execute(delete(Order).where(Order.id == order_id))
            for lvl_id, (orig_on_hand, orig_reserved) in before_levels.items():
                lvl = db.get(InventoryLevel, lvl_id)
                if lvl:
                    lvl.on_hand = orig_on_hand
                    lvl.reserved = orig_reserved
            db.execute(
                delete(AuditLog).where(
                    AuditLog.entity_id == (order_number or ""),
                )
            )
            db.execute(
                delete(AuditLog).where(
                    AuditLog.action.in_(["auth.staff.login", "shipment.create", "shipment.tracking_event"])
                )
            )
            db.execute(delete(Cart).where(Cart.user_id == "cust-01"))
            db.commit()


def test_admin_returns_full_lifecycle_pii_masking_and_rbac(
    client: TestClient,
) -> None:
    variant_id, product_id, unit_price = _find_variant_with_stock(min_stock=2)
    with SessionLocal() as db:
        warehouse = db.scalar(select(Warehouse).where(Warehouse.is_primary.is_(True)))
        assert warehouse is not None
        wh_id = warehouse.id
        lvl = db.scalar(
            select(InventoryLevel).where(
                InventoryLevel.variant_id == variant_id,
                InventoryLevel.warehouse_id == wh_id,
            )
        )
        lvl_existed = lvl is not None
        orig_on_hand = lvl.on_hand if lvl else 0
        orig_reserved = lvl.reserved if lvl else 0

    temp_order_id = f"ord-ret-{uuid4().hex[:8]}"
    temp_order_no = f"SM-9{int(uuid4().int % 90000):05d}"
    temp_oi_id = f"oi-ret-{uuid4().hex[:8]}"
    created_rma: str | None = None

    try:
        # Seed a delivered test order owned by Clara Vance (cust-01)
        now = datetime.now(timezone.utc)
        with SessionLocal() as db:
            order = Order(
                id=temp_order_id,
                order_number=temp_order_no,
                customer_id="cust-01",
                customer_email="customer@example.com",
                customer_name="Clara Vance",
                status=OrderStatus.DELIVERED.value,
                payment_status="paid",
                fulfillment_status="fulfilled",
                shipping_address_snapshot={
                    "fullName": "Clara Vance",
                    "line1": "240 Mercer St",
                    "city": "New York",
                    "state": "NY",
                    "postalCode": "10012",
                    "country": "US",
                    "phone": "(212) 555-0148",
                },
                shipping_method_id="ship-standard",
                shipping_method_name="Standard Ground",
                subtotal_cents=unit_price,
                shipping_cents=0,
                tax_cents=0,
                discount_cents=0,
                total_cents=unit_price,
                created_at=now,
                updated_at=now,
            )
            order.items = [
                OrderItem(
                    id=temp_oi_id,
                    order_id=temp_order_id,
                    product_id=product_id,
                    variant_id=variant_id,
                    sku="TEST-RMA-SKU",
                    product_name="Test Return Item",
                    variant_title="Default",
                    image_url="",
                    unit_price_cents=unit_price,
                    quantity=1,
                    total_cents=unit_price,
                    fulfilled_quantity=1,
                )
            ]
            db.add(order)
            db.commit()

        # 1. Customer submits return request
        _login_customer(client, "customer@example.com")
        ret_res = client.post(
            "/v1/account/returns",
            json={
                "orderNumber": temp_order_no,
                "reason": "Too small, unopened box",
                "preferredResolution": "refund",
                "items": [{"orderItemId": temp_oi_id, "quantity": 1}],
            },
        )
        assert ret_res.status_code == 201, ret_res.text
        created_rma = ret_res.json()["rmaNumber"]
        assert ret_res.json()["status"] == "requested"

        # 2. Support transitions requested -> approved -> label_issued -> in_transit
        client.cookies.clear()
        _login_staff_role(client, "support")
        assert (
            client.post(
                f"/v1/admin/returns/{created_rma}/transition",
                json={"status": "approved", "note": "Eligible within 30d window"},
            ).status_code
            == 200
        )
        lbl_res = client.post(
            f"/v1/admin/returns/{created_rma}/transition",
            json={"status": "label_issued", "carrier": "UPS"},
        )
        assert lbl_res.status_code == 200
        assert lbl_res.json()["returnLabel"]["carrier"] == "UPS"

        assert (
            client.post(
                f"/v1/admin/returns/{created_rma}/transition",
                json={"status": "in_transit"},
            ).status_code
            == 200
        )

        # 3. Fulfillment receives -> inspects (resellable + restock)
        client.cookies.clear()
        _login_staff_role(client, "fulfillment")
        assert (
            client.post(
                f"/v1/admin/returns/{created_rma}/transition",
                json={"status": "received"},
            ).status_code
            == 200
        )
        insp = client.post(
            f"/v1/admin/returns/{created_rma}/inspect",
            json={
                "condition": "resellable",
                "outcome": "refund_pending",
                "notes": "Factory seal intact",
                "restockWarehouseId": wh_id,
            },
        )
        assert insp.status_code == 200, insp.text
        assert insp.json()["status"] == "refund_pending"

        with SessionLocal() as db:
            restock_mov = db.scalar(
                select(InventoryMovement).where(
                    InventoryMovement.reference_id == created_rma,
                    InventoryMovement.type == InventoryMovementType.RETURN_RESTOCK.value,
                )
            )
            assert restock_mov is not None
            assert restock_mov.quantity_delta == 1

        # 4. Support receives 403 on /refund
        client.cookies.clear()
        _login_staff_role(client, "support")
        assert (
            client.post(
                f"/v1/admin/returns/{created_rma}/refund",
                json={"refundStatus": "processed"},
            ).status_code
            == 403
        )

        # 5. Store Manager processes refund -> closes RMA
        client.cookies.clear()
        _login_staff_role(client, "store_manager")
        ref_res = client.post(
            f"/v1/admin/returns/{created_rma}/refund",
            json={"refundStatus": "processed", "note": "Full simulated refund issued"},
        )
        assert ref_res.status_code == 200, ref_res.text
        assert ref_res.json()["status"] == "refunded"

        close_res = client.post(
            f"/v1/admin/returns/{created_rma}/transition",
            json={"status": "closed"},
        )
        assert close_res.status_code == 200
        assert close_res.json()["status"] == "closed"

        # 6. Analyst sees masked customerEmail
        client.cookies.clear()
        _login_staff_role(client, "analyst")
        analyst_ret = client.get(f"/v1/admin/returns/{created_rma}")
        assert analyst_ret.status_code == 200
        assert analyst_ret.json()["customerEmail"] == "c***@example.com"
    finally:
        with SessionLocal() as db:
            if created_rma:
                db.execute(
                    delete(InventoryMovement).where(
                        InventoryMovement.reference_id == created_rma
                    )
                )
                db.execute(
                    delete(ReturnRequest).where(ReturnRequest.rma_number == created_rma)
                )
                db.execute(
                    delete(AuditLog).where(AuditLog.entity_id == created_rma)
                )
            db.execute(delete(Order).where(Order.id == temp_order_id))
            cur_lvl = db.scalar(
                select(InventoryLevel).where(
                    InventoryLevel.variant_id == variant_id,
                    InventoryLevel.warehouse_id == wh_id,
                )
            )
            if cur_lvl:
                if lvl_existed:
                    cur_lvl.on_hand = orig_on_hand
                    cur_lvl.reserved = orig_reserved
                else:
                    db.delete(cur_lvl)
            db.execute(delete(AuditLog).where(AuditLog.action == "auth.staff.login"))
            db.commit()
