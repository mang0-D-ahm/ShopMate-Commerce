from __future__ import annotations

from uuid import uuid4

from fastapi import APIRouter, Body, Depends, HTTPException, Request, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.core.config import settings
from app.core.database import get_db
from app.core.deps import get_current_customer, get_optional_customer
from app.models.catalog import ProductVariant
from app.models.enums import ProductStatus
from app.models.orders import Cart, CartItem
from app.models.users import User
from app.schemas.storefront import (
    AddCartItemIn,
    CartOut,
    MergeCartIn,
    UpdateCartItemIn,
)
from app.services.storefront_helpers import (
    get_variant_available_stock,
    get_variant_available_stock_map,
    hydrate_cart_out,
    resolve_product_primary_image,
)

GUEST_CART_COOKIE_NAME = "shopmate_guest_cart_id"
GUEST_CART_HEADER_NAME = "X-Cart-Session"

router = APIRouter(prefix="/v1/store/cart", tags=["Storefront — Cart"])


def _extract_guest_session_id(request: Request) -> str | None:
    cookie_val = request.cookies.get(GUEST_CART_COOKIE_NAME)
    if cookie_val:
        return cookie_val.strip() or None
    header_val = request.headers.get(GUEST_CART_HEADER_NAME)
    if header_val:
        return header_val.strip() or None
    return None


def _set_guest_cart_cookie(response: Response, session_id: str) -> None:
    response.set_cookie(
        key=GUEST_CART_COOKIE_NAME,
        value=session_id,
        httponly=True,
        samesite="lax",
        secure=(settings.APP_ENV.lower() == "production"),
        path="/",
        max_age=30 * 86400,
    )
    response.headers[GUEST_CART_HEADER_NAME] = session_id


def _load_active_cart(
    db: Session,
    customer: User | None,
    guest_session_id: str | None,
) -> Cart | None:
    if customer is not None:
        return db.scalar(
            select(Cart)
            .options(selectinload(Cart.items))
            .where(Cart.user_id == customer.id)
            .order_by(Cart.updated_at.desc())
        )
    if guest_session_id:
        return db.scalar(
            select(Cart)
            .options(selectinload(Cart.items))
            .where(
                Cart.session_id == guest_session_id,
                Cart.user_id.is_(None),
            )
        )
    return None


def _get_or_create_cart(
    db: Session,
    response: Response,
    customer: User | None,
    guest_session_id: str | None,
) -> Cart:
    existing = _load_active_cart(db, customer, guest_session_id)
    if existing is not None:
        return existing

    if customer is not None:
        cart = Cart(
            id=f"cart-{uuid4().hex[:12]}",
            user_id=customer.id,
            session_id=None,
        )
        db.add(cart)
        db.flush()
        return cart

    sid = guest_session_id or str(uuid4())
    cart = Cart(
        id=f"cart-{uuid4().hex[:12]}",
        user_id=None,
        session_id=sid,
    )
    db.add(cart)
    db.flush()
    _set_guest_cart_cookie(response, sid)
    return cart


@router.get("/", response_model=CartOut)
def get_cart(
    request: Request,
    customer: User | None = Depends(get_optional_customer),
    db: Session = Depends(get_db),
) -> CartOut:
    guest_sid = _extract_guest_session_id(request)
    cart = _load_active_cart(db, customer, guest_sid)
    return hydrate_cart_out(db, cart)


@router.post("/items", response_model=CartOut)
def add_cart_item(
    payload: AddCartItemIn,
    request: Request,
    response: Response,
    customer: User | None = Depends(get_optional_customer),
    db: Session = Depends(get_db),
) -> CartOut:
    variant = db.scalar(
        select(ProductVariant)
        .options(selectinload(ProductVariant.product))
        .where(ProductVariant.id == payload.variant_id)
    )
    if not variant or not variant.product or variant.product.status != ProductStatus.ACTIVE.value:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Active product variant not found.",
        )

    available = get_variant_available_stock(db, variant.id)
    guest_sid = _extract_guest_session_id(request)
    cart = _get_or_create_cart(db, response, customer, guest_sid)

    existing_item = next(
        (item for item in cart.items if item.variant_id == variant.id),
        None,
    )
    new_qty = (existing_item.quantity if existing_item else 0) + payload.quantity
    if new_qty > available:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "INSUFFICIENT_STOCK",
                "message": f"Only {available} unit(s) available for SKU {variant.sku}.",
                "variantId": variant.id,
                "sku": variant.sku,
                "availableStock": available,
                "requestedQuantity": new_qty,
            },
        )

    image_url = resolve_product_primary_image(variant.product)
    if existing_item:
        existing_item.quantity = new_qty
        existing_item.unit_price_cents = variant.price_cents
        existing_item.image_url = image_url
    else:
        db.add(
            CartItem(
                id=f"ci-{uuid4().hex[:12]}",
                cart_id=cart.id,
                product_id=variant.product_id,
                variant_id=variant.id,
                sku=variant.sku,
                product_name=variant.product.name,
                variant_title=variant.title,
                image_url=image_url,
                unit_price_cents=variant.price_cents,
                quantity=new_qty,
            )
        )

    db.commit()
    db.refresh(cart)
    return hydrate_cart_out(db, cart)


@router.patch("/items/{variant_id}", response_model=CartOut)
def update_cart_item(
    variant_id: str,
    payload: UpdateCartItemIn,
    request: Request,
    customer: User | None = Depends(get_optional_customer),
    db: Session = Depends(get_db),
) -> CartOut:
    guest_sid = _extract_guest_session_id(request)
    cart = _load_active_cart(db, customer, guest_sid)
    if not cart:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Cart not found.",
        )

    target = next((item for item in cart.items if item.variant_id == variant_id), None)
    if not target:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Item not found in cart.",
        )

    if payload.quantity == 0:
        db.delete(target)
        db.commit()
        db.refresh(cart)
        return hydrate_cart_out(db, cart)

    available = get_variant_available_stock(db, variant_id)
    if payload.quantity > available:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "INSUFFICIENT_STOCK",
                "message": f"Only {available} unit(s) available for SKU {target.sku}.",
                "variantId": variant_id,
                "sku": target.sku,
                "availableStock": available,
                "requestedQuantity": payload.quantity,
            },
        )

    target.quantity = payload.quantity
    db.commit()
    db.refresh(cart)
    return hydrate_cart_out(db, cart)


@router.delete("/items/{variant_id}", response_model=CartOut)
def delete_cart_item(
    variant_id: str,
    request: Request,
    customer: User | None = Depends(get_optional_customer),
    db: Session = Depends(get_db),
) -> CartOut:
    guest_sid = _extract_guest_session_id(request)
    cart = _load_active_cart(db, customer, guest_sid)
    if not cart:
        return CartOut(id=None, items=[], itemCount=0, subtotalCents=0)

    target = next((item for item in cart.items if item.variant_id == variant_id), None)
    if not target:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Item not found in cart.",
        )

    db.delete(target)
    db.commit()
    db.refresh(cart)
    return hydrate_cart_out(db, cart)


@router.delete("/", response_model=CartOut)
def clear_cart(
    request: Request,
    customer: User | None = Depends(get_optional_customer),
    db: Session = Depends(get_db),
) -> CartOut:
    guest_sid = _extract_guest_session_id(request)
    cart = _load_active_cart(db, customer, guest_sid)
    if not cart:
        return CartOut(id=None, items=[], itemCount=0, subtotalCents=0)

    for item in list(cart.items):
        db.delete(item)
    db.commit()
    db.refresh(cart)
    return hydrate_cart_out(db, cart)


@router.post("/merge", response_model=CartOut)
def merge_guest_cart(
    request: Request,
    response: Response,
    payload: MergeCartIn = Body(default_factory=MergeCartIn),
    customer: User = Depends(get_current_customer),
    db: Session = Depends(get_db),
) -> CartOut:
    guest_sid = _extract_guest_session_id(request)
    guest_cart = (
        _load_active_cart(db, None, guest_sid) if guest_sid else None
    )

    customer_cart = _load_active_cart(db, customer, None)
    if customer_cart is None:
        customer_cart = Cart(
            id=f"cart-{uuid4().hex[:12]}",
            user_id=customer.id,
            session_id=None,
        )
        db.add(customer_cart)
        db.flush()

    desired_qty_by_variant: dict[str, int] = {}
    for item in customer_cart.items:
        desired_qty_by_variant[item.variant_id] = item.quantity

    if guest_cart:
        for item in guest_cart.items:
            desired_qty_by_variant[item.variant_id] = (
                desired_qty_by_variant.get(item.variant_id, 0) + item.quantity
            )

    for incoming in payload.items:
        desired_qty_by_variant[incoming.variant_id] = (
            desired_qty_by_variant.get(incoming.variant_id, 0) + incoming.quantity
        )

    variant_ids = list(desired_qty_by_variant.keys())
    if variant_ids:
        variants = db.scalars(
            select(ProductVariant)
            .options(selectinload(ProductVariant.product))
            .where(ProductVariant.id.in_(variant_ids))
        ).all()
        variants_by_id = {v.id: v for v in variants}
        stock_map = get_variant_available_stock_map(db, variant_ids)

        existing_by_variant = {
            item.variant_id: item for item in customer_cart.items
        }

        for vid, req_qty in desired_qty_by_variant.items():
            variant = variants_by_id.get(vid)
            if (
                not variant
                or not variant.product
                or variant.product.status != ProductStatus.ACTIVE.value
            ):
                continue

            max_avail = stock_map.get(vid, 0)
            capped_qty = min(req_qty, max_avail)
            existing_item = existing_by_variant.get(vid)

            if capped_qty <= 0:
                if existing_item:
                    db.delete(existing_item)
                continue

            image_url = resolve_product_primary_image(variant.product)
            if existing_item:
                existing_item.quantity = capped_qty
                existing_item.unit_price_cents = variant.price_cents
                existing_item.image_url = image_url
            else:
                db.add(
                    CartItem(
                        id=f"ci-{uuid4().hex[:12]}",
                        cart_id=customer_cart.id,
                        product_id=variant.product_id,
                        variant_id=variant.id,
                        sku=variant.sku,
                        product_name=variant.product.name,
                        variant_title=variant.title,
                        image_url=image_url,
                        unit_price_cents=variant.price_cents,
                        quantity=capped_qty,
                    )
                )

    if guest_cart is not None:
        db.delete(guest_cart)

    response.delete_cookie(
        key=GUEST_CART_COOKIE_NAME,
        httponly=True,
        samesite="lax",
        secure=(settings.APP_ENV.lower() == "production"),
        path="/",
    )

    db.commit()
    db.refresh(customer_cart)
    return hydrate_cart_out(db, customer_cart)
