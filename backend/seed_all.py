from __future__ import annotations

import argparse
from datetime import datetime, timedelta, timezone
import os
import random
import sys
from typing import Any

from argon2 import PasswordHasher
from faker import Faker
import pyotp
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.commerce_rules import (
    ALLOWED_ORDER_TRANSITIONS,
    ALLOWED_RETURN_TRANSITIONS,
    generate_tracking_number,
)
from app.core.config import settings
from app.core.database import SessionLocal
from app.core.rbac import get_permissions_for_role
from app.core.security import encrypt_mfa_secret
from app.models import (
    Address,
    Banner,
    Brand,
    Category,
    CmsPage,
    Faq,
    InventoryLevel,
    InventoryMovement,
    Order,
    OrderItem,
    OrderStatusHistory,
    Product,
    ProductQuestion,
    ProductVariant,
    ReturnItem,
    ReturnRequest,
    Review,
    Shipment,
    ShippingMethod,
    SupportTicket,
    TicketMessage,
    TrackingEvent,
    User,
    Warehouse,
)
from app.models.enums import (
    BannerPlacement,
    CarrierCode,
    FulfillmentStatus,
    InventoryMovementType,
    OrderStatus,
    PaymentStatus,
    ProductStatus,
    RefundStatus,
    ReturnStatus,
    ReviewStatus,
    ShipmentStatus,
    StaffRole,
    TicketCategory,
    TicketPriority,
    TicketSenderType,
    TicketStatus,
    UserStatus,
    UserType,
)
from seed import seed_database

US_STATES_PLUS_DC = [
    "AL", "AK", "AZ", "AR", "CA", "CO", "CT", "DE", "FL", "GA",
    "HI", "ID", "IL", "IN", "IA", "KS", "KY", "LA", "ME", "MD",
    "MA", "MI", "MN", "MS", "MO", "MT", "NE", "NV", "NH", "NJ",
    "NM", "NY", "NC", "ND", "OH", "OK", "OR", "PA", "RI", "SC",
    "SD", "TN", "TX", "UT", "VT", "VA", "WA", "WV", "WI", "WY",
    "DC",
]

PROFILE_TARGETS: dict[str, dict[str, int]] = {
    "small": {
        "root_categories": 10,
        "subcategories_per_root": 4,
        "brands": 16,
        "products": 100,
        "customers": 50,
        "staff": 15,
        "warehouses": 10,
        "primary_warehouses": 3,
        "orders": 100,
        "returns": 20,
        "reviews": 300,
        "questions": 50,
        "tickets": 30,
        "cms_pages": 10,
        "banners": 10,
        "faqs": 20,
    },
    "full": {
        "root_categories": 10,
        "subcategories_per_root": 4,
        "brands": 100,
        "products": 1000,
        "customers": 500,
        "staff": 100,
        "warehouses": 100,
        "primary_warehouses": 8,
        "orders": 1000,
        "returns": 200,
        "reviews": 3000,
        "questions": 500,
        "tickets": 300,
        "cms_pages": 50,
        "banners": 50,
        "faqs": 150,
    },
}

ORDER_TRANSITION_PATHS: dict[str, list[str]] = {
    OrderStatus.PENDING.value: [OrderStatus.PENDING.value],
    OrderStatus.CONFIRMED.value: [OrderStatus.PENDING.value, OrderStatus.CONFIRMED.value],
    OrderStatus.ON_HOLD.value: [
        OrderStatus.PENDING.value,
        OrderStatus.CONFIRMED.value,
        OrderStatus.ON_HOLD.value,
    ],
    OrderStatus.PROCESSING.value: [
        OrderStatus.PENDING.value,
        OrderStatus.CONFIRMED.value,
        OrderStatus.PROCESSING.value,
    ],
    OrderStatus.PARTIALLY_SHIPPED.value: [
        OrderStatus.PENDING.value,
        OrderStatus.CONFIRMED.value,
        OrderStatus.PROCESSING.value,
        OrderStatus.PARTIALLY_SHIPPED.value,
    ],
    OrderStatus.SHIPPED.value: [
        OrderStatus.PENDING.value,
        OrderStatus.CONFIRMED.value,
        OrderStatus.PROCESSING.value,
        OrderStatus.SHIPPED.value,
    ],
    OrderStatus.DELIVERED.value: [
        OrderStatus.PENDING.value,
        OrderStatus.CONFIRMED.value,
        OrderStatus.PROCESSING.value,
        OrderStatus.SHIPPED.value,
        OrderStatus.DELIVERED.value,
    ],
    OrderStatus.COMPLETED.value: [
        OrderStatus.PENDING.value,
        OrderStatus.CONFIRMED.value,
        OrderStatus.PROCESSING.value,
        OrderStatus.SHIPPED.value,
        OrderStatus.DELIVERED.value,
        OrderStatus.COMPLETED.value,
    ],
    OrderStatus.CANCELLED.value: [
        OrderStatus.PENDING.value,
        OrderStatus.CONFIRMED.value,
        OrderStatus.CANCELLED.value,
    ],
}

RETURN_TRANSITION_PATHS: dict[str, list[str]] = {
    ReturnStatus.REQUESTED.value: [ReturnStatus.REQUESTED.value],
    ReturnStatus.APPROVED.value: [ReturnStatus.REQUESTED.value, ReturnStatus.APPROVED.value],
    ReturnStatus.REJECTED.value: [ReturnStatus.REQUESTED.value, ReturnStatus.REJECTED.value],
    ReturnStatus.LABEL_ISSUED.value: [
        ReturnStatus.REQUESTED.value,
        ReturnStatus.APPROVED.value,
        ReturnStatus.LABEL_ISSUED.value,
    ],
    ReturnStatus.IN_TRANSIT.value: [
        ReturnStatus.REQUESTED.value,
        ReturnStatus.APPROVED.value,
        ReturnStatus.LABEL_ISSUED.value,
        ReturnStatus.IN_TRANSIT.value,
    ],
    ReturnStatus.RECEIVED.value: [
        ReturnStatus.REQUESTED.value,
        ReturnStatus.APPROVED.value,
        ReturnStatus.LABEL_ISSUED.value,
        ReturnStatus.IN_TRANSIT.value,
        ReturnStatus.RECEIVED.value,
    ],
    ReturnStatus.INSPECTED.value: [
        ReturnStatus.REQUESTED.value,
        ReturnStatus.APPROVED.value,
        ReturnStatus.LABEL_ISSUED.value,
        ReturnStatus.IN_TRANSIT.value,
        ReturnStatus.RECEIVED.value,
        ReturnStatus.INSPECTED.value,
    ],
    ReturnStatus.REFUND_PENDING.value: [
        ReturnStatus.REQUESTED.value,
        ReturnStatus.APPROVED.value,
        ReturnStatus.LABEL_ISSUED.value,
        ReturnStatus.IN_TRANSIT.value,
        ReturnStatus.RECEIVED.value,
        ReturnStatus.INSPECTED.value,
        ReturnStatus.REFUND_PENDING.value,
    ],
    ReturnStatus.REFUNDED.value: [
        ReturnStatus.REQUESTED.value,
        ReturnStatus.APPROVED.value,
        ReturnStatus.LABEL_ISSUED.value,
        ReturnStatus.IN_TRANSIT.value,
        ReturnStatus.RECEIVED.value,
        ReturnStatus.INSPECTED.value,
        ReturnStatus.REFUND_PENDING.value,
        ReturnStatus.REFUNDED.value,
    ],
    ReturnStatus.EXCHANGED.value: [
        ReturnStatus.REQUESTED.value,
        ReturnStatus.APPROVED.value,
        ReturnStatus.LABEL_ISSUED.value,
        ReturnStatus.IN_TRANSIT.value,
        ReturnStatus.RECEIVED.value,
        ReturnStatus.INSPECTED.value,
        ReturnStatus.EXCHANGED.value,
    ],
    ReturnStatus.CLOSED.value: [
        ReturnStatus.REQUESTED.value,
        ReturnStatus.APPROVED.value,
        ReturnStatus.LABEL_ISSUED.value,
        ReturnStatus.IN_TRANSIT.value,
        ReturnStatus.RECEIVED.value,
        ReturnStatus.INSPECTED.value,
        ReturnStatus.REFUND_PENDING.value,
        ReturnStatus.REFUNDED.value,
        ReturnStatus.CLOSED.value,
    ],
}


def assert_not_production() -> None:
    env_val = (os.environ.get("APP_ENV") or settings.APP_ENV or "").strip().lower()
    if env_val == "production":
        print(
            "REFUSING TO SEED: APP_ENV is set to 'production'. Aborting.",
            file=sys.stderr,
        )
        raise SystemExit(1)


def _validate_transition_path(
    path: list[str], transition_map: dict[str, list[str]]
) -> None:
    for prev_s, next_s in zip(path, path[1:]):
        if next_s not in transition_map.get(prev_s, []):
            raise ValueError(f"Invalid state machine replay step: {prev_s} -> {next_s}")


def run_seed_all(
    db: Session, *, profile: str = "small", seed: int = 42
) -> dict[str, Any]:
    assert_not_production()
    if profile not in PROFILE_TARGETS:
        raise ValueError(f"Unsupported profile '{profile}'. Expected 'small' or 'full'.")

    cfg = PROFILE_TARGETS[profile]
    rng = random.Random(seed)
    fake = Faker("en_US")
    fake.seed_instance(seed)

    # 1. Seed canonical baseline JSON (fixed demo accounts, shipping methods, base catalog)
    base_summary = seed_database(db)

    now = datetime.now(timezone.utc)
    ph = PasswordHasher()
    customer_hash = ph.hash("ShopMateDemo123!")
    staff_hash = ph.hash("AdminShopMate123!")
    base_totp = encrypt_mfa_secret(pyotp.random_base32())

    added_counts: dict[str, int] = dict(base_summary)

    # ------------------------------------------------------------------
    # 2. Categories (up to 10 root categories x 4 subcategories = 50)
    # ------------------------------------------------------------------
    existing_cats = db.scalars(select(Category)).all()
    existing_cat_slugs = {c.slug for c in existing_cats}
    root_cats = [c for c in existing_cats if c.parent_id is None]
    new_cats: list[Category] = []

    idx = 1
    while len(root_cats) < cfg["root_categories"]:
        slug = f"dept-{seed}-{idx:02d}"
        if slug not in existing_cat_slugs:
            rc = Category(
                id=f"fk-cat-root-{idx:03d}",
                parent_id=None,
                slug=slug,
                name=f"{fake.word().title()} Department {idx}",
                description=fake.sentence(nb_words=10),
                image_url=f"https://picsum.photos/seed/{slug}/640/480",
                sort_order=len(root_cats) + 1,
            )
            new_cats.append(rc)
            root_cats.append(rc)
            existing_cat_slugs.add(slug)
        idx += 1

    db.add_all(new_cats)
    db.flush()
    added_counts["categories_fk"] = len(new_cats)

    all_cats = db.scalars(select(Category)).all()
    subcats_by_parent: dict[str, list[Category]] = {}
    for c in all_cats:
        if c.parent_id:
            subcats_by_parent.setdefault(c.parent_id, []).append(c)

    new_subcats: list[Category] = []
    sub_idx = 1
    for rc in root_cats[: cfg["root_categories"]]:
        cur_subs = subcats_by_parent.get(rc.id, [])
        while len(cur_subs) < cfg["subcategories_per_root"]:
            slug = f"{rc.slug}-sub-{sub_idx:03d}"
            if slug not in existing_cat_slugs:
                sc = Category(
                    id=f"fk-cat-sub-{sub_idx:04d}",
                    parent_id=rc.id,
                    slug=slug,
                    name=f"{rc.name.split()[0]} {fake.word().title()} Series",
                    description=fake.sentence(nb_words=8),
                    image_url=f"https://picsum.photos/seed/{slug}/640/480",
                    sort_order=len(cur_subs) + 1,
                )
                new_subcats.append(sc)
                cur_subs.append(sc)
                existing_cat_slugs.add(slug)
            sub_idx += 1

    db.add_all(new_subcats)
    db.flush()
    added_counts["subcategories_fk"] = len(new_subcats)
    leaf_categories = db.scalars(
        select(Category).where(Category.parent_id.is_not(None))
    ).all() or root_cats

    # ------------------------------------------------------------------
    # 3. Brands
    # ------------------------------------------------------------------
    existing_brands = db.scalars(select(Brand)).all()
    brand_slugs = {b.slug for b in existing_brands}
    new_brands: list[Brand] = []
    b_idx = 1
    while len(existing_brands) + len(new_brands) < cfg["brands"]:
        slug = f"brand-fk-{b_idx:04d}"
        if slug not in brand_slugs:
            company = fake.company().replace(",", "")
            new_brands.append(
                Brand(
                    id=f"fk-brand-{b_idx:04d}",
                    slug=slug,
                    name=f"{company} Goods",
                    description=fake.catch_phrase(),
                    logo_url=f"https://picsum.photos/seed/{slug}/200/200",
                    website_url=f"https://example.com/{slug}",
                )
            )
            brand_slugs.add(slug)
        b_idx += 1
    db.add_all(new_brands)
    db.flush()
    all_brands = db.scalars(select(Brand)).all()
    added_counts["brands_fk"] = len(new_brands)

    # ------------------------------------------------------------------
    # 4. Warehouses (target count with exact primary target)
    # ------------------------------------------------------------------
    existing_wh = db.scalars(select(Warehouse)).all()
    wh_codes = {w.code for w in existing_wh}
    primary_count = sum(1 for w in existing_wh if w.is_primary)
    new_wh: list[Warehouse] = []
    w_idx = 1
    while len(existing_wh) + len(new_wh) < cfg["warehouses"]:
        st = US_STATES_PLUS_DC[(w_idx - 1) % len(US_STATES_PLUS_DC)]
        code = f"{st}-HUB-{w_idx:03d}"
        if code not in wh_codes:
            make_primary = primary_count < cfg["primary_warehouses"]
            if make_primary:
                primary_count += 1
            new_wh.append(
                Warehouse(
                    id=f"fk-wh-{w_idx:03d}",
                    code=code,
                    name=f"{fake.city()} Regional Fulfillment {w_idx}",
                    city=fake.city(),
                    state=st if len(st) == 2 else "NY",
                    is_primary=make_primary,
                )
            )
            wh_codes.add(code)
        w_idx += 1
    db.add_all(new_wh)
    db.flush()
    all_warehouses = db.scalars(select(Warehouse)).all()
    primary_warehouses = [w for w in all_warehouses if w.is_primary] or all_warehouses
    added_counts["warehouses_fk"] = len(new_wh)

    # ------------------------------------------------------------------
    # 5. Customers (all 50 states + DC) & Staff (all 7 roles)
    # ------------------------------------------------------------------
    existing_emails = {e.lower() for e in db.scalars(select(User.email)).all()}
    existing_customers = db.scalars(
        select(User).where(User.user_type == UserType.CUSTOMER.value)
    ).all()
    existing_staff = db.scalars(
        select(User).where(User.user_type == UserType.STAFF.value)
    ).all()

    new_users: list[User] = []
    new_addresses: list[Address] = []
    c_idx = 1
    while len(existing_customers) + sum(
        1 for u in new_users if u.user_type == UserType.CUSTOMER.value
    ) < cfg["customers"]:
        email = f"cust.fk.{c_idx:04d}@example.com"
        if email not in existing_emails:
            uid = f"fk-cust-{c_idx:04d}"
            full_name = fake.name()
            state_code = US_STATES_PLUS_DC[(c_idx - 1) % len(US_STATES_PLUS_DC)]
            created = now - timedelta(days=rng.randint(1, 365))
            u = User(
                id=uid,
                email=email,
                full_name=full_name,
                phone=fake.numerify("(###) 555-####"),
                user_type=UserType.CUSTOMER.value,
                staff_role=None,
                permissions=[],
                status=UserStatus.ACTIVE.value,
                password_hash=customer_hash,
                mfa_enabled=False,
                mfa_secret=None,
                failed_login_attempts=0,
                email_verified_at=created,
                created_at=created,
                last_login_at=created + timedelta(days=1),
            )
            new_users.append(u)
            new_addresses.append(
                Address(
                    id=f"fk-addr-{c_idx:04d}",
                    user_id=uid,
                    label="Home",
                    full_name=full_name,
                    line1=fake.street_address(),
                    city=fake.city(),
                    state=state_code,
                    postal_code=fake.zipcode(),
                    country="US",
                    phone=u.phone or "(212) 555-0100",
                    is_default=True,
                )
            )
            existing_emails.add(email)
        c_idx += 1

    roles_cycle = [r.value for r in StaffRole]
    s_idx = 1
    while len(existing_staff) + sum(
        1 for u in new_users if u.user_type == UserType.STAFF.value
    ) < cfg["staff"]:
        role = roles_cycle[(s_idx - 1) % len(roles_cycle)]
        email = f"staff.fk.{s_idx:04d}@shopmate.com"
        if email not in existing_emails:
            new_users.append(
                User(
                    id=f"fk-staff-{s_idx:04d}",
                    email=email,
                    full_name=fake.name(),
                    phone=fake.numerify("(###) 555-####"),
                    user_type=UserType.STAFF.value,
                    staff_role=role,
                    permissions=get_permissions_for_role(role),
                    status=UserStatus.ACTIVE.value,
                    password_hash=staff_hash,
                    mfa_enabled=True,
                    mfa_secret=base_totp,
                    failed_login_attempts=0,
                    created_at=now - timedelta(days=rng.randint(10, 400)),
                )
            )
            existing_emails.add(email)
        s_idx += 1

    db.add_all(new_users)
    db.flush()
    db.add_all(new_addresses)
    db.flush()
    added_counts["users_fk"] = len(new_users)

    all_customers = db.scalars(
        select(User).where(
            User.user_type == UserType.CUSTOMER.value,
            User.status == UserStatus.ACTIVE.value,
        )
    ).all()
    all_staff = db.scalars(
        select(User).where(
            User.user_type == UserType.STAFF.value,
            User.status == UserStatus.ACTIVE.value,
        )
    ).all()

    # ------------------------------------------------------------------
    # 6. Products & Variants (~2.5 variants/product) + Inventory Levels
    # ------------------------------------------------------------------
    existing_prods = db.scalars(select(Product)).all()
    prod_slugs = {p.slug for p in existing_prods}
    existing_skus = {s for s in db.scalars(select(ProductVariant.sku)).all()}

    new_prods: list[Product] = []
    new_variants: list[ProductVariant] = []
    new_levels: list[InventoryLevel] = []

    p_idx = 1
    while len(existing_prods) + len(new_prods) < cfg["products"]:
        slug = f"shopmate-item-{seed}-{p_idx:04d}"
        if slug in prod_slugs:
            p_idx += 1
            continue
        prod_id = f"fk-prod-{p_idx:04d}"
        cat = leaf_categories[(p_idx - 1) % len(leaf_categories)]
        brand = all_brands[(p_idx - 1) % len(all_brands)]
        created_dt = now - timedelta(days=rng.randint(1, 240))
        prod = Product(
            id=prod_id,
            category_id=cat.id,
            brand_id=brand.id,
            slug=slug,
            name=f"{brand.name.split()[0]} {fake.word().title()} {fake.word().title()} {p_idx}",
            short_desc=fake.sentence(nb_words=10),
            description=f"<p>{fake.paragraph(nb_sentences=3)}</p>",
            specs={"material": fake.word().title(), "warranty": "2 Years US"},
            status=ProductStatus.ACTIVE.value,
            rating_avg=round(rng.uniform(3.6, 5.0), 2),
            rating_count=rng.randint(2, 65),
            tags=[cat.slug, "us-shipped"],
            images=[
                {
                    "url": f"https://picsum.photos/seed/{slug}/800/800",
                    "alt": slug,
                    "isPrimary": True,
                }
            ],
            is_featured=(p_idx % 8 == 0),
            is_best_seller=(p_idx % 6 == 0),
            is_new_arrival=(p_idx % 5 == 0),
            created_at=created_dt,
            updated_at=created_dt,
        )
        new_prods.append(prod)
        prod_slugs.add(slug)

        v_count = 3 if p_idx % 2 == 0 else 2  # avg ~2.5 variants per product
        for v_i in range(v_count):
            sku = f"FK-{p_idx:04d}-V{v_i + 1}"
            if sku in existing_skus:
                sku = f"FK-{p_idx:04d}-V{v_i + 1}-{seed}"
            existing_skus.add(sku)
            vid = f"fk-var-{p_idx:04d}-{v_i + 1}"
            price = rng.choice([1999, 2999, 4500, 6900, 9900, 14900, 22900])
            new_variants.append(
                ProductVariant(
                    id=vid,
                    product_id=prod_id,
                    sku=sku,
                    title=["Standard", "Pro", "Studio"][v_i % 3],
                    price_cents=price,
                    compare_at_cents=price + 1500 if v_i == 0 else None,
                    weight_grams=rng.randint(150, 2200),
                    options={"edition": ["Standard", "Pro", "Studio"][v_i % 3]},
                    is_default=(v_i == 0),
                )
            )
            prim_wh = primary_warehouses[(p_idx + v_i) % len(primary_warehouses)]
            new_levels.append(
                InventoryLevel(
                    id=f"fk-lvl-{p_idx:04d}-{v_i + 1}-0",
                    variant_id=vid,
                    warehouse_id=prim_wh.id,
                    on_hand=rng.randint(40, 140),
                    reserved=0,
                    reorder_point=10,
                    updated_at=now,
                )
            )
        p_idx += 1

    db.add_all(new_prods)
    db.flush()
    db.add_all(new_variants)
    db.flush()
    db.add_all(new_levels)
    db.flush()
    added_counts["products_fk"] = len(new_prods)
    added_counts["variants_fk"] = len(new_variants)

    all_variants = db.scalars(select(ProductVariant)).all()
    all_prods_map = {p.id: p for p in db.scalars(select(Product)).all()}
    levels_by_variant: dict[str, InventoryLevel] = {}
    for lvl in db.scalars(select(InventoryLevel)).all():
        levels_by_variant.setdefault(lvl.variant_id, lvl)

    shipping_methods = db.scalars(
        select(ShippingMethod).where(ShippingMethod.is_active.is_(True))
    ).all()

    # ------------------------------------------------------------------
    # 7. Orders, State-Machine Histories, Shipments & Inventory Balance
    # ------------------------------------------------------------------
    existing_orders = db.scalars(select(Order)).all()
    existing_order_numbers = {o.order_number for o in existing_orders}
    existing_shipments_cnt = int(db.scalar(select(func.count(Shipment.id))) or 0)
    target_shipments = int(cfg["orders"] * 0.9)

    order_status_cycle = [
        OrderStatus.PENDING.value,
        OrderStatus.CONFIRMED.value,
        OrderStatus.ON_HOLD.value,
        OrderStatus.PROCESSING.value,
        OrderStatus.PARTIALLY_SHIPPED.value,
        OrderStatus.SHIPPED.value,
        OrderStatus.DELIVERED.value,
        OrderStatus.COMPLETED.value,
        OrderStatus.CANCELLED.value,
    ]
    carriers = [CarrierCode.UPS.value, CarrierCode.USPS.value, CarrierCode.FEDEX.value]

    new_orders: list[Order] = []
    new_order_items: list[OrderItem] = []
    new_histories: list[OrderStatusHistory] = []
    new_shipments: list[Shipment] = []
    new_tracking_events: list[TrackingEvent] = []
    delivered_orders_pool: list[tuple[Order, list[OrderItem]]] = []

    o_idx = 1
    next_sm_num = 200001
    while len(existing_orders) + len(new_orders) < cfg["orders"]:
        order_num = f"SM-{next_sm_num}"
        next_sm_num += 1
        if order_num in existing_order_numbers:
            continue
        existing_order_numbers.add(order_num)

        cust = all_customers[(o_idx - 1) % len(all_customers)]
        target_status = order_status_cycle[(o_idx - 1) % len(order_status_cycle)]
        path = ORDER_TRANSITION_PATHS[target_status]
        _validate_transition_path(path, ALLOWED_ORDER_TRANSITIONS)

        order_created = now - timedelta(days=rng.randint(1, 90), hours=rng.randint(1, 20))
        ship_method = shipping_methods[(o_idx - 1) % len(shipping_methods)]
        order_id = f"fk-ord-{o_idx:05d}"

        variant = all_variants[(o_idx * 3) % len(all_variants)]
        prod = all_prods_map.get(variant.product_id)
        qty = rng.randint(1, 3) if target_status == OrderStatus.PARTIALLY_SHIPPED.value else rng.randint(1, 2)
        if target_status == OrderStatus.PARTIALLY_SHIPPED.value:
            qty = max(2, qty)

        # Ensure inventory level stays balanced (reserved <= on_hand)
        lvl = levels_by_variant.get(variant.id)
        if lvl is not None and target_status in {
            OrderStatus.PENDING.value,
            OrderStatus.CONFIRMED.value,
            OrderStatus.ON_HOLD.value,
        }:
            if lvl.reserved + qty > lvl.on_hand:
                lvl.on_hand = lvl.reserved + qty + 15
            lvl.reserved += qty

        subtotal_cents = variant.price_cents * qty
        shipping_cents = ship_method.price_cents
        total_cents = subtotal_cents + shipping_cents

        if target_status == OrderStatus.PENDING.value:
            pay_status = PaymentStatus.UNPAID.value
        elif target_status == OrderStatus.CANCELLED.value:
            pay_status = PaymentStatus.VOIDED.value
        else:
            pay_status = PaymentStatus.PAID.value

        if target_status == OrderStatus.PARTIALLY_SHIPPED.value:
            ful_status = FulfillmentStatus.PARTIALLY_FULFILLED.value
            fulfilled_qty = qty - 1
        elif target_status in {
            OrderStatus.SHIPPED.value,
            OrderStatus.DELIVERED.value,
            OrderStatus.COMPLETED.value,
        }:
            ful_status = FulfillmentStatus.FULFILLED.value
            fulfilled_qty = qty
        else:
            ful_status = FulfillmentStatus.UNFULFILLED.value
            fulfilled_qty = 0

        ord_obj = Order(
            id=order_id,
            order_number=order_num,
            idempotency_key=f"fk-idem-{order_id}",
            customer_id=cust.id,
            customer_email=cust.email,
            customer_name=cust.full_name,
            status=target_status,
            payment_status=pay_status,
            fulfillment_status=ful_status,
            shipping_address_snapshot={
                "fullName": cust.full_name,
                "line1": "100 Main St",
                "city": "New York",
                "state": US_STATES_PLUS_DC[(o_idx - 1) % len(US_STATES_PLUS_DC)],
                "postalCode": "10012",
                "country": "US",
                "phone": cust.phone or "(212) 555-0100",
            },
            shipping_method_id=ship_method.id,
            shipping_method_name=ship_method.name,
            subtotal_cents=subtotal_cents,
            shipping_cents=shipping_cents,
            tax_cents=0,
            discount_cents=0,
            total_cents=total_cents,
            cancelled_at=(order_created + timedelta(hours=2))
            if target_status == OrderStatus.CANCELLED.value
            else None,
            cancellation_reason="Seeded cancellation"
            if target_status == OrderStatus.CANCELLED.value
            else None,
            created_at=order_created,
            updated_at=order_created + timedelta(hours=len(path)),
        )
        new_orders.append(ord_obj)

        oi = OrderItem(
            id=f"fk-oi-{o_idx:05d}-1",
            order_id=order_id,
            product_id=variant.product_id,
            variant_id=variant.id,
            sku=variant.sku,
            product_name=prod.name if prod else "ShopMate Item",
            variant_title=variant.title,
            image_url="",
            unit_price_cents=variant.price_cents,
            quantity=qty,
            total_cents=subtotal_cents,
            fulfilled_quantity=fulfilled_qty,
        )
        new_order_items.append(oi)

        if target_status in {OrderStatus.DELIVERED.value, OrderStatus.COMPLETED.value}:
            delivered_orders_pool.append((ord_obj, [oi]))

        # Replay full history along ALLOWED_ORDER_TRANSITIONS
        for step_i, step_status in enumerate(path):
            new_histories.append(
                OrderStatusHistory(
                    id=f"fk-osh-{o_idx:05d}-{step_i}",
                    order_id=order_id,
                    status=step_status,
                    from_status=path[step_i - 1] if step_i > 0 else None,
                    to_status=step_status,
                    note=f"Order transitioned to {step_status}",
                    actor_name="Seed Replayer",
                    created_at=order_created + timedelta(hours=step_i + 1),
                )
            )

        # Create realistic shipments (~90% ratio or matching fulfilled statuses)
        if fulfilled_qty > 0 or (
            existing_shipments_cnt + len(new_shipments) < target_shipments
            and target_status == OrderStatus.PROCESSING.value
        ):
            shp_id = f"fk-shp-{o_idx:05d}"
            carrier = carriers[(o_idx - 1) % len(carriers)]
            wh = primary_warehouses[(o_idx - 1) % len(primary_warehouses)]
            trk = generate_tracking_number(carrier, o_idx + seed)
            if target_status in {OrderStatus.DELIVERED.value, OrderStatus.COMPLETED.value}:
                shp_status = ShipmentStatus.DELIVERED.value
            elif target_status == OrderStatus.SHIPPED.value:
                shp_status = ShipmentStatus.IN_TRANSIT.value
            else:
                shp_status = ShipmentStatus.LABEL_CREATED.value

            shipped_at = (
                order_created + timedelta(hours=4)
                if shp_status != ShipmentStatus.LABEL_CREATED.value
                else None
            )
            delivered_at = (
                order_created + timedelta(days=2)
                if shp_status == ShipmentStatus.DELIVERED.value
                else None
            )
            new_shipments.append(
                Shipment(
                    id=shp_id,
                    order_id=order_id,
                    order_number=order_num,
                    warehouse_id=wh.id,
                    carrier=carrier,
                    tracking_number=trk,
                    status=shp_status,
                    items=[
                        {
                            "orderItemId": oi.id,
                            "variantId": oi.variant_id,
                            "sku": oi.sku,
                            "productName": oi.product_name,
                            "quantity": max(1, fulfilled_qty),
                        }
                    ],
                    shipped_at=shipped_at,
                    estimated_delivery_at=order_created + timedelta(days=3),
                    delivered_at=delivered_at,
                    created_at=order_created + timedelta(hours=3),
                )
            )
            new_tracking_events.append(
                TrackingEvent(
                    id=f"fk-te-{o_idx:05d}-1",
                    shipment_id=shp_id,
                    status=shp_status,
                    location=f"{wh.city}, {wh.state}",
                    description=f"Shipment status: {shp_status}",
                    occurred_at=delivered_at or shipped_at or order_created + timedelta(hours=3),
                )
            )
        o_idx += 1

    db.add_all(new_orders)
    db.flush()
    db.add_all(new_order_items)
    db.add_all(new_histories)
    db.add_all(new_shipments)
    db.flush()
    db.add_all(new_tracking_events)
    db.flush()
    added_counts["orders_fk"] = len(new_orders)
    added_counts["shipments_fk"] = len(new_shipments)

    # ------------------------------------------------------------------
    # 8. Returns / RMAs (replay ALLOWED_RETURN_TRANSITIONS)
    # ------------------------------------------------------------------
    existing_ret_cnt = int(db.scalar(select(func.count(ReturnRequest.id))) or 0)
    ret_status_cycle = [
        ReturnStatus.REQUESTED.value,
        ReturnStatus.APPROVED.value,
        ReturnStatus.LABEL_ISSUED.value,
        ReturnStatus.IN_TRANSIT.value,
        ReturnStatus.RECEIVED.value,
        ReturnStatus.INSPECTED.value,
        ReturnStatus.REFUND_PENDING.value,
        ReturnStatus.REFUNDED.value,
        ReturnStatus.EXCHANGED.value,
        ReturnStatus.CLOSED.value,
    ]
    new_returns: list[ReturnRequest] = []
    new_return_items: list[ReturnItem] = []

    if delivered_orders_pool:
        r_idx = 1
        while existing_ret_cnt + len(new_returns) < cfg["returns"]:
            ord_obj, ord_items = delivered_orders_pool[
                (r_idx - 1) % len(delivered_orders_pool)
            ]
            oi = ord_items[0]
            target_ret_status = ret_status_cycle[(r_idx - 1) % len(ret_status_cycle)]
            path = RETURN_TRANSITION_PATHS[target_ret_status]
            _validate_transition_path(path, ALLOWED_RETURN_TRANSITIONS)

            ret_id = f"fk-ret-{r_idx:05d}"
            rma_num = f"RMA-{30000 + r_idx}"
            timeline = [
                {
                    "id": f"fk-rt-{r_idx}-{si}",
                    "status": st,
                    "note": f"RMA progressed to {st}",
                    "actorName": "Support Ops",
                    "createdAt": (ord_obj.updated_at + timedelta(hours=si + 1)).isoformat(),
                }
                for si, st in enumerate(path)
            ]
            refund_st = (
                RefundStatus.PROCESSED.value
                if target_ret_status in {ReturnStatus.REFUNDED.value, ReturnStatus.CLOSED.value}
                else None
            )
            new_returns.append(
                ReturnRequest(
                    id=ret_id,
                    rma_number=rma_num,
                    order_id=ord_obj.id,
                    order_number=ord_obj.order_number,
                    customer_id=ord_obj.customer_id,
                    customer_name=ord_obj.customer_name,
                    customer_email=ord_obj.customer_email,
                    reason="Ordered wrong size / preference",
                    preferred_resolution="refund",
                    status=target_ret_status,
                    refund_amount_cents=oi.unit_price_cents,
                    refund_status=refund_st,
                    activity_log=timeline,
                    created_at=ord_obj.updated_at + timedelta(hours=1),
                    updated_at=ord_obj.updated_at + timedelta(hours=len(path)),
                )
            )
            new_return_items.append(
                ReturnItem(
                    id=f"{ret_id}-ri-1",
                    return_id=ret_id,
                    order_item_id=oi.id,
                    variant_id=oi.variant_id,
                    sku=oi.sku,
                    product_name=oi.product_name,
                    quantity=1,
                    unit_price_cents=oi.unit_price_cents,
                )
            )
            r_idx += 1

    db.add_all(new_returns)
    db.flush()
    db.add_all(new_return_items)
    added_counts["returns_fk"] = len(new_returns)

    # ------------------------------------------------------------------
    # 9. Reviews, Product Questions & Support Tickets
    # ------------------------------------------------------------------
    all_prods = list(all_prods_map.values())
    existing_rev_cnt = int(db.scalar(select(func.count(Review.id))) or 0)
    new_reviews: list[Review] = []
    rev_i = 1
    rev_statuses = [
        ReviewStatus.APPROVED.value,
        ReviewStatus.APPROVED.value,
        ReviewStatus.APPROVED.value,
        ReviewStatus.PENDING.value,
        ReviewStatus.FLAGGED.value,
    ]
    while existing_rev_cnt + len(new_reviews) < cfg["reviews"]:
        prod = all_prods[(rev_i - 1) % len(all_prods)]
        cust = all_customers[(rev_i - 1) % len(all_customers)]
        new_reviews.append(
            Review(
                id=f"fk-rev-{rev_i:05d}",
                product_id=prod.id,
                customer_id=cust.id,
                author_name=cust.full_name,
                rating=rng.choice([3, 4, 4, 5, 5]),
                title=fake.sentence(nb_words=5)[:120],
                body=fake.paragraph(nb_sentences=2),
                verified_purchase=(rev_i % 3 != 0),
                status=rev_statuses[(rev_i - 1) % len(rev_statuses)],
                helpful_count=rng.randint(0, 18),
                created_at=now - timedelta(days=rng.randint(1, 180)),
            )
        )
        rev_i += 1
    db.add_all(new_reviews)
    added_counts["reviews_fk"] = len(new_reviews)

    existing_pq_cnt = int(db.scalar(select(func.count(ProductQuestion.id))) or 0)
    new_pqs: list[ProductQuestion] = []
    pq_i = 1
    while existing_pq_cnt + len(new_pqs) < cfg["questions"]:
        prod = all_prods[(pq_i - 1) % len(all_prods)]
        cust = all_customers[(pq_i - 1) % len(all_customers)]
        answers = (
            [
                {
                    "id": f"fk-ans-{pq_i}",
                    "authorName": "ShopMate Support",
                    "authorRole": "staff",
                    "body": fake.sentence(nb_words=12),
                    "createdAt": (now - timedelta(days=2)).isoformat(),
                }
            ]
            if pq_i % 2 == 0
            else []
        )
        new_pqs.append(
            ProductQuestion(
                id=f"fk-pq-{pq_i:05d}",
                product_id=prod.id,
                customer_id=cust.id,
                author_name=cust.full_name,
                question=f"{fake.sentence(nb_words=8)}?",
                answers=answers,
                created_at=now - timedelta(days=rng.randint(1, 120)),
            )
        )
        pq_i += 1
    db.add_all(new_pqs)
    added_counts["questions_fk"] = len(new_pqs)

    existing_tkt_cnt = int(db.scalar(select(func.count(SupportTicket.id))) or 0)
    tkt_cats = [c.value for c in TicketCategory]
    tkt_pris = [p.value for p in TicketPriority]
    tkt_stats = [s.value for s in TicketStatus]
    new_tkts: list[SupportTicket] = []
    new_tmsgs: list[TicketMessage] = []
    t_i = 1
    while existing_tkt_cnt + len(new_tkts) < cfg["tickets"]:
        cust = all_customers[(t_i - 1) % len(all_customers)]
        assignee = all_staff[(t_i - 1) % len(all_staff)]
        tid = f"fk-tkt-{t_i:05d}"
        created = now - timedelta(days=rng.randint(1, 60))
        new_tkts.append(
            SupportTicket(
                id=tid,
                ticket_number=f"SUP-{50000 + t_i}",
                customer_id=cust.id,
                customer_name=cust.full_name,
                customer_email=cust.email,
                subject=fake.sentence(nb_words=6)[:200],
                category=tkt_cats[(t_i - 1) % len(tkt_cats)],
                priority=tkt_pris[(t_i - 1) % len(tkt_pris)],
                status=tkt_stats[(t_i - 1) % len(tkt_stats)],
                assigned_staff_id=assignee.id,
                assigned_staff_name=assignee.full_name,
                ai_handoff=(t_i % 4 == 0),
                created_at=created,
                updated_at=created + timedelta(hours=3),
            )
        )
        new_tmsgs.append(
            TicketMessage(
                id=f"fk-tm-{t_i:05d}-1",
                ticket_id=tid,
                sender_id=cust.id,
                sender_name=cust.full_name,
                sender_type=TicketSenderType.CUSTOMER.value,
                body=fake.paragraph(nb_sentences=2),
                is_internal_note=False,
                created_at=created,
            )
        )
        t_i += 1
    db.add_all(new_tkts)
    db.flush()
    db.add_all(new_tmsgs)
    added_counts["tickets_fk"] = len(new_tkts)

    # ------------------------------------------------------------------
    # 10. CMS Pages, Banners & FAQs
    # ------------------------------------------------------------------
    existing_pages = db.scalars(select(CmsPage)).all()
    page_slugs = {p.slug for p in existing_pages}
    new_pages: list[CmsPage] = []
    pg_i = 1
    while len(existing_pages) + len(new_pages) < cfg["cms_pages"]:
        slug = f"guide-fk-{seed}-{pg_i:03d}"
        if slug not in page_slugs:
            new_pages.append(
                CmsPage(
                    id=f"fk-cms-{pg_i:04d}",
                    slug=slug,
                    title=f"ShopMate Guide {pg_i}: {fake.bs().title()}",
                    summary=fake.sentence(nb_words=10),
                    body=f"<p>{fake.paragraph(nb_sentences=4)}</p>",
                    is_published=True,
                    updated_at=now,
                )
            )
            page_slugs.add(slug)
        pg_i += 1
    db.add_all(new_pages)

    existing_ban_cnt = int(db.scalar(select(func.count(Banner.id))) or 0)
    placements = [b.value for b in BannerPlacement]
    new_banners: list[Banner] = []
    bn_i = 1
    while existing_ban_cnt + len(new_banners) < cfg["banners"]:
        new_banners.append(
            Banner(
                id=f"fk-ban-{bn_i:04d}",
                title=f"Seasonal Feature {bn_i}",
                subtitle=fake.catch_phrase(),
                cta_label="Explore Collection",
                cta_href="/products",
                image_url=f"https://picsum.photos/seed/ban-{bn_i}/1200/500",
                placement=placements[(bn_i - 1) % len(placements)],
                is_active=(bn_i % 3 != 0),
                sort_order=existing_ban_cnt + bn_i,
            )
        )
        bn_i += 1
    db.add_all(new_banners)

    existing_faq_cnt = int(db.scalar(select(func.count(Faq.id))) or 0)
    faq_cats = ["Shipping", "Returns", "Orders", "Account", "Warranty"]
    new_faqs: list[Faq] = []
    fq_i = 1
    while existing_faq_cnt + len(new_faqs) < cfg["faqs"]:
        new_faqs.append(
            Faq(
                id=f"fk-faq-{fq_i:04d}",
                category=faq_cats[(fq_i - 1) % len(faq_cats)],
                question=f"{fake.sentence(nb_words=9)}?",
                answer=f"<p>{fake.paragraph(nb_sentences=2)}</p>",
                sort_order=existing_faq_cnt + fq_i,
                is_published=True,
            )
        )
        fq_i += 1
    db.add_all(new_faqs)

    db.commit()
    return added_counts


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(
        description="Deterministic Faker seeder for ShopMate Commerce."
    )
    parser.add_argument(
        "--profile",
        choices=["small", "full"],
        default="small",
        help="Seed scale profile ('small' ~10%% or 'full' Section 13 scale).",
    )
    parser.add_argument(
        "--seed",
        type=int,
        default=42,
        help="Deterministic PRNG seed for Faker & Python random.",
    )
    args = parser.parse_args(argv)

    assert_not_production()
    with SessionLocal() as db:
        summary = run_seed_all(db, profile=args.profile, seed=args.seed)
    print(f"seed_all completed (profile={args.profile}, seed={args.seed}):", summary)


if __name__ == "__main__":
    main()
