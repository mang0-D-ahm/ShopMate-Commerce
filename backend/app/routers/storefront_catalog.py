from __future__ import annotations

import math
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import Text, cast, func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.core.database import get_db
from app.core.pagination import decode_cursor, encode_cursor
from app.models.catalog import Brand, Category, Product, ProductVariant
from app.models.content import Banner, CmsPage, Faq
from app.models.enums import ProductStatus, ReviewStatus
from app.models.orders import ShippingMethod
from app.models.support import ProductQuestion, Review
from app.schemas.storefront import (
    BannerOut,
    BrandOut,
    CategoryOut,
    CmsPageOut,
    FaqOut,
    PaginatedProductsOut,
    ProductDetailOut,
    ProductQuestionOut,
    ProductSummaryOut,
    ReviewOut,
    ShippingMethodOut,
    VariantOut,
)
from app.services.storefront_helpers import (
    enum_str,
    get_variant_available_stock_map,
)

router = APIRouter(prefix="/v1/store", tags=["Storefront — Catalog & Content"])


def _build_variant_out(variant: ProductVariant, stock_map: dict[str, int]) -> VariantOut:
    return VariantOut(
        id=variant.id,
        productId=variant.product_id,
        sku=variant.sku,
        title=variant.title,
        priceCents=variant.price_cents,
        compareAtCents=variant.compare_at_cents,
        weightGrams=variant.weight_grams,
        options=variant.options or {},
        isDefault=variant.is_default,
        availableStock=stock_map.get(variant.id, 0),
    )


def _build_product_summary(
    product: Product,
    stock_map: dict[str, int],
) -> ProductSummaryOut:
    variant_outs = [_build_variant_out(v, stock_map) for v in product.variants]
    default_variant = next(
        (v for v in variant_outs if v.is_default),
        variant_outs[0] if variant_outs else None,
    )
    min_price_cents = (
        min(v.price_cents for v in variant_outs) if variant_outs else 0
    )
    total_available_stock = sum(v.available_stock for v in variant_outs)

    return ProductSummaryOut(
        id=product.id,
        categoryId=product.category_id,
        categorySlug=product.category.slug if product.category else "",
        categoryName=product.category.name if product.category else "",
        brandId=product.brand_id,
        brandSlug=product.brand.slug if product.brand else "",
        brandName=product.brand.name if product.brand else "",
        slug=product.slug,
        name=product.name,
        shortDesc=product.short_desc,
        status=enum_str(product.status),
        ratingAvg=product.rating_avg,
        ratingCount=product.rating_count,
        tags=product.tags or [],
        images=product.images or [],
        isFeatured=product.is_featured,
        isBestSeller=product.is_best_seller,
        isNewArrival=product.is_new_arrival,
        defaultVariant=default_variant,
        minPriceCents=min_price_cents,
        totalAvailableStock=total_available_stock,
        createdAt=product.created_at,
        updatedAt=product.updated_at,
    )


@router.get("/categories", response_model=list[CategoryOut])
def list_categories(db: Session = Depends(get_db)) -> list[CategoryOut]:
    categories = db.scalars(
        select(Category).order_by(Category.sort_order.asc(), Category.name.asc())
    ).all()
    direct_counts_rows = db.execute(
        select(Product.category_id, func.count(Product.id))
        .where(Product.status == ProductStatus.ACTIVE.value)
        .group_by(Product.category_id)
    ).all()
    direct_counts = {cid: int(cnt) for cid, cnt in direct_counts_rows}

    children_by_parent: dict[str, list[str]] = {}
    for cat in categories:
        if cat.parent_id:
            children_by_parent.setdefault(cat.parent_id, []).append(cat.id)

    def _subtree_count(cat_id: str) -> int:
        total = direct_counts.get(cat_id, 0)
        for child_id in children_by_parent.get(cat_id, []):
            total += _subtree_count(child_id)
        return total

    return [
        CategoryOut(
            id=cat.id,
            parentId=cat.parent_id,
            slug=cat.slug,
            name=cat.name,
            description=cat.description,
            imageUrl=cat.image_url,
            sortOrder=cat.sort_order,
            activeProductCount=_subtree_count(cat.id),
        )
        for cat in categories
    ]


@router.get("/brands", response_model=list[BrandOut])
def list_brands(db: Session = Depends(get_db)) -> list[BrandOut]:
    brands = db.scalars(select(Brand).order_by(Brand.name.asc())).all()
    counts_rows = db.execute(
        select(Product.brand_id, func.count(Product.id))
        .where(Product.status == ProductStatus.ACTIVE.value)
        .group_by(Product.brand_id)
    ).all()
    counts = {bid: int(cnt) for bid, cnt in counts_rows}

    return [
        BrandOut(
            id=b.id,
            slug=b.slug,
            name=b.name,
            description=b.description,
            logoUrl=b.logo_url,
            websiteUrl=b.website_url,
            activeProductCount=counts.get(b.id, 0),
        )
        for b in brands
    ]


@router.get("/products", response_model=PaginatedProductsOut)
def list_products(
    q: str | None = Query(default=None),
    category: str | None = Query(default=None),
    brand: str | None = Query(default=None),
    min_price_cents: int | None = Query(default=None, ge=0),
    max_price_cents: int | None = Query(default=None, ge=0),
    in_stock: bool | None = Query(default=None),
    featured: bool | None = Query(default=None),
    best_seller: bool | None = Query(default=None),
    new_arrival: bool | None = Query(default=None),
    sort: Literal["featured", "price_asc", "price_desc", "rating", "newest"] = Query(
        default="featured"
    ),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=12, ge=1, le=50),
    cursor: str | None = Query(default=None),
    limit: int | None = Query(default=None, ge=1, le=50),
    db: Session = Depends(get_db),
) -> PaginatedProductsOut:
    eff_size = limit if limit is not None else page_size
    if cursor is not None:
        cursor_data = decode_cursor(cursor)
        raw_offset = cursor_data.get("o")
        if not isinstance(raw_offset, int) or raw_offset < 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid product pagination cursor.",
            )
        offset = raw_offset
        eff_page = (offset // eff_size) + 1
    else:
        offset = (page - 1) * eff_size
        eff_page = page

    stmt = (
        select(Product)
        .options(
            selectinload(Product.variants),
            selectinload(Product.category),
            selectinload(Product.brand),
        )
        .where(Product.status == ProductStatus.ACTIVE.value)
    )

    if category and category.strip():
        target_cat = db.scalar(
            select(Category).where(
                func.lower(Category.slug) == category.strip().lower()
            )
        )
        if not target_cat:
            return PaginatedProductsOut(
                items=[], total=0, page=page, pageSize=page_size, totalPages=0
            )
        all_cats = db.scalars(select(Category)).all()
        children_map: dict[str, list[str]] = {}
        for c in all_cats:
            if c.parent_id:
                children_map.setdefault(c.parent_id, []).append(c.id)
        cat_ids: list[str] = []
        queue = [target_cat.id]
        while queue:
            curr = queue.pop(0)
            cat_ids.append(curr)
            queue.extend(children_map.get(curr, []))
        stmt = stmt.where(Product.category_id.in_(cat_ids))

    if brand and brand.strip():
        target_brand = db.scalar(
            select(Brand).where(func.lower(Brand.slug) == brand.strip().lower())
        )
        if not target_brand:
            return PaginatedProductsOut(
                items=[], total=0, page=page, pageSize=page_size, totalPages=0
            )
        stmt = stmt.where(Product.brand_id == target_brand.id)

    if q and q.strip():
        pattern = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                Product.name.ilike(pattern),
                Product.short_desc.ilike(pattern),
                Product.description.ilike(pattern),
                cast(Product.tags, Text).ilike(pattern),
                Product.variants.any(ProductVariant.sku.ilike(pattern)),
            )
        )

    if featured is True:
        stmt = stmt.where(Product.is_featured.is_(True))
    if best_seller is True:
        stmt = stmt.where(Product.is_best_seller.is_(True))
    if new_arrival is True:
        stmt = stmt.where(Product.is_new_arrival.is_(True))

    products = db.scalars(stmt).all()
    all_variant_ids = [v.id for p in products for v in p.variants]
    stock_map = get_variant_available_stock_map(db, all_variant_ids)

    summaries = [_build_product_summary(p, stock_map) for p in products]

    # Price & live stock filters
    filtered: list[ProductSummaryOut] = []
    for item in summaries:
        if min_price_cents is not None and item.min_price_cents < min_price_cents:
            continue
        if max_price_cents is not None and item.min_price_cents > max_price_cents:
            continue
        if in_stock is True and item.total_available_stock <= 0:
            continue
        filtered.append(item)

    if sort == "price_asc":
        filtered.sort(key=lambda p: (p.min_price_cents, p.name))
    elif sort == "price_desc":
        filtered.sort(key=lambda p: (-p.min_price_cents, p.name))
    elif sort == "rating":
        filtered.sort(key=lambda p: (-p.rating_avg, -p.rating_count, p.name))
    elif sort == "newest":
        filtered.sort(key=lambda p: p.created_at, reverse=True)
    else:
        filtered.sort(
            key=lambda p: (
                0 if p.is_featured else 1,
                0 if p.is_best_seller else 1,
                -p.rating_avg,
                p.name,
            )
        )

    total = len(filtered)
    total_pages = math.ceil(total / eff_size) if total > 0 else 0
    paginated = filtered[offset : offset + eff_size]
    next_cursor = (
        encode_cursor({"o": offset + len(paginated)})
        if (offset + len(paginated)) < total
        else None
    )

    return PaginatedProductsOut(
        items=paginated,
        total=total,
        page=eff_page,
        pageSize=eff_size,
        totalPages=total_pages,
        nextCursor=next_cursor,
    )


@router.get("/products/{slug}", response_model=ProductDetailOut)
def get_product_detail(slug: str, db: Session = Depends(get_db)) -> ProductDetailOut:
    product = db.scalar(
        select(Product)
        .options(
            selectinload(Product.variants),
            selectinload(Product.category),
            selectinload(Product.brand),
        )
        .where(
            Product.slug == slug,
            Product.status == ProductStatus.ACTIVE.value,
        )
    )
    if not product:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Product not found.",
        )

    variant_ids = [v.id for v in product.variants]
    stock_map = get_variant_available_stock_map(db, variant_ids)
    summary = _build_product_summary(product, stock_map)
    variant_outs = [_build_variant_out(v, stock_map) for v in product.variants]

    approved_reviews = db.scalars(
        select(Review)
        .where(
            Review.product_id == product.id,
            Review.status == ReviewStatus.APPROVED.value,
        )
        .order_by(Review.created_at.desc())
    ).all()

    questions = db.scalars(
        select(ProductQuestion)
        .where(ProductQuestion.product_id == product.id)
        .order_by(ProductQuestion.created_at.desc())
    ).all()

    return ProductDetailOut(
        **summary.model_dump(by_alias=False),
        description=product.description,
        specs=product.specs or {},
        variants=variant_outs,
        reviews=[
            ReviewOut(
                id=r.id,
                productId=r.product_id,
                authorName=r.author_name,
                rating=r.rating,
                title=r.title,
                body=r.body,
                verifiedPurchase=r.verified_purchase,
                helpfulCount=r.helpful_count,
                createdAt=r.created_at,
            )
            for r in approved_reviews
        ],
        questions=[
            ProductQuestionOut(
                id=q.id,
                productId=q.product_id,
                authorName=q.author_name,
                question=q.question,
                answers=q.answers or [],
                createdAt=q.created_at,
            )
            for q in questions
        ],
    )


@router.get("/shipping-methods", response_model=list[ShippingMethodOut])
def list_shipping_methods(db: Session = Depends(get_db)) -> list[ShippingMethodOut]:
    methods = db.scalars(
        select(ShippingMethod)
        .where(ShippingMethod.is_active.is_(True))
        .order_by(ShippingMethod.price_cents.asc())
    ).all()
    return [
        ShippingMethodOut(
            id=m.id,
            name=m.name,
            carrier=enum_str(m.carrier),
            estimatedDays=m.estimated_days,
            priceCents=m.price_cents,
            description=m.description,
            isActive=m.is_active,
        )
        for m in methods
    ]


@router.get("/cms/banners", response_model=list[BannerOut])
def list_cms_banners(db: Session = Depends(get_db)) -> list[BannerOut]:
    banners = db.scalars(
        select(Banner)
        .where(Banner.is_active.is_(True))
        .order_by(Banner.sort_order.asc())
    ).all()
    return [
        BannerOut(
            id=b.id,
            title=b.title,
            subtitle=b.subtitle,
            ctaLabel=b.cta_label,
            ctaHref=b.cta_href,
            imageUrl=b.image_url,
            placement=enum_str(b.placement),
            isActive=b.is_active,
            sortOrder=b.sort_order,
        )
        for b in banners
    ]


@router.get("/cms/pages/{slug}", response_model=CmsPageOut)
def get_cms_page(slug: str, db: Session = Depends(get_db)) -> CmsPageOut:
    page = db.scalar(
        select(CmsPage).where(
            CmsPage.slug == slug,
            CmsPage.is_published.is_(True),
        )
    )
    if not page:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="CMS page not found.",
        )
    return CmsPageOut(
        id=page.id,
        slug=page.slug,
        title=page.title,
        summary=page.summary,
        body=page.body,
        isPublished=page.is_published,
        updatedAt=page.updated_at,
    )


@router.get("/cms/faqs", response_model=list[FaqOut])
def list_cms_faqs(
    category: str | None = Query(default=None),
    db: Session = Depends(get_db),
) -> list[FaqOut]:
    stmt = select(Faq).where(Faq.is_published.is_(True))
    if category and category.strip():
        stmt = stmt.where(func.lower(Faq.category) == category.strip().lower())
    faqs = db.scalars(stmt.order_by(Faq.sort_order.asc())).all()
    return [
        FaqOut(
            id=f.id,
            category=f.category,
            question=f.question,
            answer=f.answer,
            sortOrder=f.sort_order,
            isPublished=f.is_published,
        )
        for f in faqs
    ]
