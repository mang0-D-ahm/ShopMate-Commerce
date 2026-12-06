from __future__ import annotations

from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.models.catalog import Product, ProductVariant
from app.models.inventory import InventoryLevel
from app.models.orders import Cart
from app.schemas.storefront import CartItemOut, CartOut


def enum_str(val: object) -> str:
    return str(getattr(val, "value", val))


def get_variant_available_stock_map(
    db: Session, variant_ids: list[str]
) -> dict[str, int]:
    if not variant_ids:
        return {}
    rows = db.execute(
        select(
            InventoryLevel.variant_id,
            func.coalesce(
                func.sum(InventoryLevel.on_hand - InventoryLevel.reserved), 0
            ),
        )
        .where(InventoryLevel.variant_id.in_(variant_ids))
        .group_by(InventoryLevel.variant_id)
    ).all()
    stock_map: dict[str, int] = {vid: 0 for vid in variant_ids}
    for vid, avail in rows:
        stock_map[vid] = max(0, int(avail or 0))
    return stock_map


def get_variant_available_stock(db: Session, variant_id: str) -> int:
    return get_variant_available_stock_map(db, [variant_id]).get(variant_id, 0)


def resolve_product_primary_image(product: Product) -> str:
    images = product.images or []
    for img in images:
        if img.get("isPrimary") and img.get("url"):
            return str(img["url"])
    if images and images[0].get("url"):
        return str(images[0]["url"])
    return ""


def hydrate_cart_out(db: Session, cart: Cart | None) -> CartOut:
    if cart is None or not cart.items:
        return CartOut(
            id=cart.id if cart else None,
            items=[],
            itemCount=0,
            subtotalCents=0,
        )

    variant_ids = [item.variant_id for item in cart.items]
    variants = db.scalars(
        select(ProductVariant)
        .options(selectinload(ProductVariant.product))
        .where(ProductVariant.id.in_(variant_ids))
    ).all()
    variants_by_id = {v.id: v for v in variants}
    stock_map = get_variant_available_stock_map(db, variant_ids)

    hydrated_items: list[CartItemOut] = []
    item_count = 0
    subtotal_cents = 0

    for item in cart.items:
        variant = variants_by_id.get(item.variant_id)
        product = variant.product if variant else None
        unit_price = variant.price_cents if variant else item.unit_price_cents
        sku = variant.sku if variant else item.sku
        variant_title = variant.title if variant else item.variant_title
        product_name = product.name if product else item.product_name
        product_slug = product.slug if product else ""
        image_url = (
            resolve_product_primary_image(product) if product else item.image_url
        )
        available_stock = stock_map.get(item.variant_id, 0)
        line_total = unit_price * item.quantity

        hydrated_items.append(
            CartItemOut(
                id=item.id,
                productId=item.product_id,
                productSlug=product_slug,
                variantId=item.variant_id,
                sku=sku,
                productName=product_name,
                variantTitle=variant_title,
                imageUrl=image_url,
                unitPriceCents=unit_price,
                quantity=item.quantity,
                lineTotalCents=line_total,
                availableStock=available_stock,
            )
        )
        item_count += item.quantity
        subtotal_cents += line_total

    return CartOut(
        id=cart.id,
        items=hydrated_items,
        itemCount=item_count,
        subtotalCents=subtotal_cents,
    )
