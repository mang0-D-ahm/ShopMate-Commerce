from __future__ import annotations

from datetime import datetime, timezone
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import Text, cast, func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.core.audit import log_audit_event
from app.core.database import get_db
from app.core.deps import require_permission
from app.core.sanitize import sanitize_html, sanitize_plain
from app.models.catalog import Brand, Category, Product, ProductVariant
from app.models.enums import ProductStatus
from app.models.users import User
from app.schemas.admin_ops import (
    AdminBulkImportIn,
    AdminProductCreateIn,
    AdminProductOut,
    AdminProductStatusIn,
    AdminProductUpdateIn,
    AdminVariantOut,
    BrandCreateIn,
    BrandUpdateIn,
    CategoryCreateIn,
    CategoryUpdateIn,
)
from app.schemas.auth import MessageResponse
from app.schemas.storefront import BrandOut, CategoryOut
from app.services.storefront_helpers import (
    enum_str,
    get_variant_available_stock_map,
)

router = APIRouter(prefix="/v1/admin", tags=["Admin — Catalog"])


def _to_admin_product_out(
    product: Product, stock_map: dict[str, int]
) -> AdminProductOut:
    return AdminProductOut(
        id=product.id,
        categoryId=product.category_id,
        brandId=product.brand_id,
        slug=product.slug,
        name=product.name,
        shortDesc=product.short_desc,
        description=product.description,
        specs=product.specs or {},
        status=enum_str(product.status),
        ratingAvg=product.rating_avg,
        ratingCount=product.rating_count,
        tags=product.tags or [],
        images=product.images or [],
        isFeatured=product.is_featured,
        isBestSeller=product.is_best_seller,
        isNewArrival=product.is_new_arrival,
        variants=[
            AdminVariantOut(
                id=v.id,
                productId=v.product_id,
                sku=v.sku,
                title=v.title,
                priceCents=v.price_cents,
                compareAtCents=v.compare_at_cents,
                weightGrams=v.weight_grams,
                options=v.options or {},
                isDefault=v.is_default,
                availableStock=stock_map.get(v.id, 0),
            )
            for v in product.variants
        ],
        createdAt=product.created_at,
        updatedAt=product.updated_at,
    )


def _create_single_product(db: Session, payload: AdminProductCreateIn) -> Product:
    if not db.get(Category, payload.category_id):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Category '{payload.category_id}' not found.",
        )
    if not db.get(Brand, payload.brand_id):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Brand '{payload.brand_id}' not found.",
        )

    norm_slug = payload.slug.strip().lower()
    if db.scalar(select(Product.id).where(func.lower(Product.slug) == norm_slug)):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Product slug '{norm_slug}' already exists.",
        )

    skus = [v.sku.strip().upper() for v in payload.variants]
    if len(set(skus)) != len(skus):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Duplicate SKUs within product variants.",
        )

    existing_sku = db.scalar(
        select(ProductVariant.sku).where(func.upper(ProductVariant.sku).in_(skus))
    )
    if existing_sku:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"SKU '{existing_sku}' already exists.",
        )

    now = datetime.now(timezone.utc)
    prod_id = f"prod-{uuid4().hex[:10]}"
    has_default = any(v.is_default for v in payload.variants)

    product = Product(
        id=prod_id,
        category_id=payload.category_id,
        brand_id=payload.brand_id,
        slug=norm_slug,
        name=sanitize_plain(payload.name),
        short_desc=sanitize_plain(payload.short_desc),
        description=sanitize_html(payload.description),
        specs=payload.specs,
        status=payload.status,
        rating_avg=0.0,
        rating_count=0,
        tags=[t.strip().lower() for t in payload.tags if t.strip()],
        images=payload.images,
        is_featured=payload.is_featured,
        is_best_seller=payload.is_best_seller,
        is_new_arrival=payload.is_new_arrival,
        created_at=now,
        updated_at=now,
    )
    product.variants = [
        ProductVariant(
            id=f"var-{uuid4().hex[:10]}",
            product_id=prod_id,
            sku=v.sku.strip().upper(),
            title=v.title.strip(),
            price_cents=v.price_cents,
            compare_at_cents=v.compare_at_cents,
            weight_grams=v.weight_grams,
            options=v.options,
            is_default=(v.is_default if has_default else idx == 0),
        )
        for idx, v in enumerate(payload.variants)
    ]
    db.add(product)
    return product


@router.get("/products", response_model=list[AdminProductOut])
def admin_list_products(
    q: str | None = Query(default=None),
    status_filter: str | None = Query(default=None, alias="status"),
    category: str | None = Query(default=None),
    brand: str | None = Query(default=None),
    _staff: User = Depends(require_permission("catalog", "read")),
    db: Session = Depends(get_db),
) -> list[AdminProductOut]:
    stmt = select(Product).options(selectinload(Product.variants))

    if status_filter and status_filter != "all":
        stmt = stmt.where(Product.status == status_filter)
    if category and category != "all":
        cat_obj = db.scalar(
            select(Category).where(
                or_(Category.id == category, func.lower(Category.slug) == category.lower())
            )
        )
        if not cat_obj:
            return []
        stmt = stmt.where(Product.category_id == cat_obj.id)
    if brand and brand != "all":
        brand_obj = db.scalar(
            select(Brand).where(
                or_(Brand.id == brand, func.lower(Brand.slug) == brand.lower())
            )
        )
        if not brand_obj:
            return []
        stmt = stmt.where(Product.brand_id == brand_obj.id)
    if q and q.strip():
        pat = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                Product.name.ilike(pat),
                Product.slug.ilike(pat),
                cast(Product.tags, Text).ilike(pat),
                Product.variants.any(ProductVariant.sku.ilike(pat)),
            )
        )

    products = db.scalars(stmt.order_by(Product.updated_at.desc())).all()
    stock_map = get_variant_available_stock_map(
        db, [v.id for p in products for v in p.variants]
    )
    return [_to_admin_product_out(p, stock_map) for p in products]


@router.get("/products/{product_id}", response_model=AdminProductOut)
def admin_get_product(
    product_id: str,
    _staff: User = Depends(require_permission("catalog", "read")),
    db: Session = Depends(get_db),
) -> AdminProductOut:
    product = db.scalar(
        select(Product)
        .options(selectinload(Product.variants))
        .where(Product.id == product_id)
    )
    if not product:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Product not found."
        )
    stock_map = get_variant_available_stock_map(db, [v.id for v in product.variants])
    return _to_admin_product_out(product, stock_map)


@router.post(
    "/products",
    response_model=AdminProductOut,
    status_code=status.HTTP_201_CREATED,
)
def admin_create_product(
    payload: AdminProductCreateIn,
    staff: User = Depends(require_permission("catalog", "write")),
    db: Session = Depends(get_db),
) -> AdminProductOut:
    product = _create_single_product(db, payload)
    log_audit_event(
        db,
        actor=staff,
        action="product.create",
        resource_type="Product",
        resource_id=product.id,
        summary=f"Created product '{product.name}' ({product.slug})",
        metadata={"variantCount": len(product.variants), "status": payload.status},
    )
    db.commit()
    db.refresh(product)
    stock_map = get_variant_available_stock_map(db, [v.id for v in product.variants])
    return _to_admin_product_out(product, stock_map)


@router.patch("/products/{product_id}", response_model=AdminProductOut)
def admin_update_product(
    product_id: str,
    payload: AdminProductUpdateIn,
    staff: User = Depends(require_permission("catalog", "write")),
    db: Session = Depends(get_db),
) -> AdminProductOut:
    product = db.scalar(
        select(Product)
        .options(selectinload(Product.variants))
        .where(Product.id == product_id)
    )
    if not product:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Product not found."
        )

    if payload.category_id is not None:
        if not db.get(Category, payload.category_id):
            raise HTTPException(status_code=400, detail="Category not found.")
        product.category_id = payload.category_id
    if payload.brand_id is not None:
        if not db.get(Brand, payload.brand_id):
            raise HTTPException(status_code=400, detail="Brand not found.")
        product.brand_id = payload.brand_id
    if payload.slug is not None:
        norm_slug = payload.slug.strip().lower()
        clash = db.scalar(
            select(Product.id).where(
                func.lower(Product.slug) == norm_slug, Product.id != product.id
            )
        )
        if clash:
            raise HTTPException(status_code=409, detail="Product slug already exists.")
        product.slug = norm_slug
    if payload.name is not None:
        product.name = sanitize_plain(payload.name)
    if payload.short_desc is not None:
        product.short_desc = sanitize_plain(payload.short_desc)
    if payload.description is not None:
        product.description = sanitize_html(payload.description)
    if payload.specs is not None:
        product.specs = payload.specs
    if payload.status is not None:
        product.status = payload.status
    if payload.tags is not None:
        product.tags = [t.strip().lower() for t in payload.tags if t.strip()]
    if payload.images is not None:
        product.images = payload.images
    if payload.is_featured is not None:
        product.is_featured = payload.is_featured
    if payload.is_best_seller is not None:
        product.is_best_seller = payload.is_best_seller
    if payload.is_new_arrival is not None:
        product.is_new_arrival = payload.is_new_arrival

    if payload.variants is not None:
        skus = [v.sku.strip().upper() for v in payload.variants]
        if len(set(skus)) != len(skus):
            raise HTTPException(status_code=409, detail="Duplicate variant SKUs.")
        existing_clashes = db.scalars(
            select(ProductVariant.sku).where(
                func.upper(ProductVariant.sku).in_(skus),
                ProductVariant.product_id != product.id,
            )
        ).all()
        if existing_clashes:
            raise HTTPException(
                status_code=409,
                detail=f"SKU '{existing_clashes[0]}' belongs to another product.",
            )

        existing_by_id = {v.id: v for v in product.variants}
        for v_in in payload.variants:
            if v_in.id and v_in.id in existing_by_id:
                existing_v = existing_by_id[v_in.id]
                existing_v.sku = v_in.sku.strip().upper()
                existing_v.title = v_in.title.strip()
                existing_v.price_cents = v_in.price_cents
                existing_v.compare_at_cents = v_in.compare_at_cents
                existing_v.weight_grams = v_in.weight_grams
                existing_v.options = v_in.options
                existing_v.is_default = v_in.is_default
            else:
                db.add(
                    ProductVariant(
                        id=f"var-{uuid4().hex[:10]}",
                        product_id=product.id,
                        sku=v_in.sku.strip().upper(),
                        title=v_in.title.strip(),
                        price_cents=v_in.price_cents,
                        compare_at_cents=v_in.compare_at_cents,
                        weight_grams=v_in.weight_grams,
                        options=v_in.options,
                        is_default=v_in.is_default,
                    )
                )

    product.updated_at = datetime.now(timezone.utc)
    log_audit_event(
        db,
        actor=staff,
        action="product.update",
        resource_type="Product",
        resource_id=product.id,
        summary=f"Updated product '{product.name}'",
    )
    db.commit()
    db.refresh(product)
    stock_map = get_variant_available_stock_map(db, [v.id for v in product.variants])
    return _to_admin_product_out(product, stock_map)


@router.post(
    "/products/{product_id}/duplicate",
    response_model=AdminProductOut,
    status_code=status.HTTP_201_CREATED,
)
def admin_duplicate_product(
    product_id: str,
    staff: User = Depends(require_permission("catalog", "write")),
    db: Session = Depends(get_db),
) -> AdminProductOut:
    source = db.scalar(
        select(Product)
        .options(selectinload(Product.variants))
        .where(Product.id == product_id)
    )
    if not source:
        raise HTTPException(status_code=404, detail="Product not found.")

    suffix = uuid4().hex[:6]
    new_id = f"prod-{uuid4().hex[:10]}"
    now = datetime.now(timezone.utc)

    clone = Product(
        id=new_id,
        category_id=source.category_id,
        brand_id=source.brand_id,
        slug=f"{source.slug}-copy-{suffix}",
        name=f"{source.name} (Copy)",
        short_desc=source.short_desc,
        description=source.description,
        specs=dict(source.specs or {}),
        status=ProductStatus.DRAFT.value,
        rating_avg=0.0,
        rating_count=0,
        tags=list(source.tags or []),
        images=list(source.images or []),
        is_featured=False,
        is_best_seller=False,
        is_new_arrival=False,
        created_at=now,
        updated_at=now,
    )
    clone.variants = [
        ProductVariant(
            id=f"var-{uuid4().hex[:10]}",
            product_id=new_id,
            sku=f"{v.sku}-COPY-{suffix.upper()}",
            title=v.title,
            price_cents=v.price_cents,
            compare_at_cents=v.compare_at_cents,
            weight_grams=v.weight_grams,
            options=dict(v.options or {}),
            is_default=v.is_default,
        )
        for v in source.variants
    ]
    db.add(clone)
    log_audit_event(
        db,
        actor=staff,
        action="product.duplicate",
        resource_type="Product",
        resource_id=clone.id,
        summary=f"Duplicated product '{source.name}' into draft '{clone.name}'",
        metadata={"sourceProductId": source.id},
    )
    db.commit()
    db.refresh(clone)
    return _to_admin_product_out(clone, {})


@router.patch("/products/{product_id}/status", response_model=AdminProductOut)
def admin_update_product_status(
    product_id: str,
    payload: AdminProductStatusIn,
    staff: User = Depends(require_permission("catalog", "write")),
    db: Session = Depends(get_db),
) -> AdminProductOut:
    product = db.scalar(
        select(Product)
        .options(selectinload(Product.variants))
        .where(Product.id == product_id)
    )
    if not product:
        raise HTTPException(status_code=404, detail="Product not found.")

    prev_status = enum_str(product.status)
    product.status = payload.status
    product.updated_at = datetime.now(timezone.utc)
    log_audit_event(
        db,
        actor=staff,
        action="product.status_update",
        resource_type="Product",
        resource_id=product.id,
        summary=f"Changed '{product.name}' status {prev_status} -> {payload.status}",
    )
    db.commit()
    db.refresh(product)
    stock_map = get_variant_available_stock_map(db, [v.id for v in product.variants])
    return _to_admin_product_out(product, stock_map)


@router.post(
    "/products/bulk-import",
    response_model=list[AdminProductOut],
    status_code=status.HTTP_201_CREATED,
)
def admin_bulk_import_products(
    payload: AdminBulkImportIn,
    staff: User = Depends(require_permission("catalog", "write")),
    db: Session = Depends(get_db),
) -> list[AdminProductOut]:
    batch_slugs = [p.slug.strip().lower() for p in payload.products]
    batch_skus = [v.sku.strip().upper() for p in payload.products for v in p.variants]
    if len(set(batch_slugs)) != len(batch_slugs):
        raise HTTPException(status_code=409, detail="Duplicate slugs inside bulk batch.")
    if len(set(batch_skus)) != len(batch_skus):
        raise HTTPException(status_code=409, detail="Duplicate SKUs inside bulk batch.")

    created: list[Product] = []
    for item in payload.products:
        created.append(_create_single_product(db, item))

    log_audit_event(
        db,
        actor=staff,
        action="product.bulk_import",
        resource_type="Product",
        resource_id=f"batch-{len(created)}",
        summary=f"Bulk imported {len(created)} catalog product(s)",
    )
    db.commit()
    for prod in created:
        db.refresh(prod)
    return [_to_admin_product_out(p, {}) for p in created]


# ---------------------------------------------------------------------------
# Categories & Brands CRUD
# ---------------------------------------------------------------------------


@router.get("/categories", response_model=list[CategoryOut])
def admin_list_categories(
    _staff: User = Depends(require_permission("catalog", "read")),
    db: Session = Depends(get_db),
) -> list[CategoryOut]:
    categories = db.scalars(
        select(Category).order_by(Category.sort_order.asc(), Category.name.asc())
    ).all()
    counts_rows = db.execute(
        select(Product.category_id, func.count(Product.id))
        .where(Product.status == ProductStatus.ACTIVE.value)
        .group_by(Product.category_id)
    ).all()
    counts = {cid: int(cnt) for cid, cnt in counts_rows}
    return [
        CategoryOut(
            id=c.id,
            parentId=c.parent_id,
            slug=c.slug,
            name=c.name,
            description=c.description,
            imageUrl=c.image_url,
            sortOrder=c.sort_order,
            activeProductCount=counts.get(c.id, 0),
        )
        for c in categories
    ]


@router.post(
    "/categories", response_model=CategoryOut, status_code=status.HTTP_201_CREATED
)
def admin_create_category(
    payload: CategoryCreateIn,
    staff: User = Depends(require_permission("catalog", "write")),
    db: Session = Depends(get_db),
) -> CategoryOut:
    norm_slug = payload.slug.strip().lower()
    if db.scalar(select(Category.id).where(func.lower(Category.slug) == norm_slug)):
        raise HTTPException(status_code=409, detail="Category slug already exists.")
    if payload.parent_id and not db.get(Category, payload.parent_id):
        raise HTTPException(status_code=400, detail="Parent category not found.")

    cat = Category(
        id=f"cat-{uuid4().hex[:8]}",
        parent_id=payload.parent_id,
        slug=norm_slug,
        name=payload.name.strip(),
        description=payload.description.strip(),
        image_url=payload.image_url.strip(),
        sort_order=payload.sort_order,
    )
    db.add(cat)
    log_audit_event(
        db,
        actor=staff,
        action="category.create",
        resource_type="Category",
        resource_id=cat.id,
        summary=f"Created category '{cat.name}'",
    )
    db.commit()
    db.refresh(cat)
    return CategoryOut(
        id=cat.id,
        parentId=cat.parent_id,
        slug=cat.slug,
        name=cat.name,
        description=cat.description,
        imageUrl=cat.image_url,
        sortOrder=cat.sort_order,
        activeProductCount=0,
    )


@router.patch("/categories/{category_id}", response_model=CategoryOut)
def admin_update_category(
    category_id: str,
    payload: CategoryUpdateIn,
    staff: User = Depends(require_permission("catalog", "write")),
    db: Session = Depends(get_db),
) -> CategoryOut:
    cat = db.get(Category, category_id)
    if not cat:
        raise HTTPException(status_code=404, detail="Category not found.")

    if payload.slug is not None:
        norm = payload.slug.strip().lower()
        if db.scalar(
            select(Category.id).where(
                func.lower(Category.slug) == norm, Category.id != category_id
            )
        ):
            raise HTTPException(status_code=409, detail="Category slug already exists.")
        cat.slug = norm
    if payload.name is not None:
        cat.name = payload.name.strip()
    if payload.description is not None:
        cat.description = payload.description.strip()
    if payload.image_url is not None:
        cat.image_url = payload.image_url.strip()
    if payload.sort_order is not None:
        cat.sort_order = payload.sort_order
    if payload.parent_id is not None:
        cat.parent_id = payload.parent_id or None

    log_audit_event(
        db,
        actor=staff,
        action="category.update",
        resource_type="Category",
        resource_id=cat.id,
        summary=f"Updated category '{cat.name}'",
    )
    db.commit()
    db.refresh(cat)
    cnt = (
        db.scalar(
            select(func.count(Product.id)).where(
                Product.category_id == cat.id,
                Product.status == ProductStatus.ACTIVE.value,
            )
        )
        or 0
    )
    return CategoryOut(
        id=cat.id,
        parentId=cat.parent_id,
        slug=cat.slug,
        name=cat.name,
        description=cat.description,
        imageUrl=cat.image_url,
        sortOrder=cat.sort_order,
        activeProductCount=int(cnt),
    )


@router.delete("/categories/{category_id}", response_model=MessageResponse)
def admin_delete_category(
    category_id: str,
    staff: User = Depends(require_permission("catalog", "write")),
    db: Session = Depends(get_db),
) -> MessageResponse:
    cat = db.get(Category, category_id)
    if not cat:
        raise HTTPException(status_code=404, detail="Category not found.")

    has_children = db.scalar(
        select(Category.id).where(Category.parent_id == category_id)
    )
    if has_children:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot delete category that still has child subcategories.",
        )

    has_products = db.scalar(
        select(Product.id).where(Product.category_id == category_id)
    )
    if has_products:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot delete category with assigned products.",
        )

    cat_name = cat.name
    db.delete(cat)
    log_audit_event(
        db,
        actor=staff,
        action="category.delete",
        resource_type="Category",
        resource_id=category_id,
        summary=f"Deleted category '{cat_name}'",
    )
    db.commit()
    return MessageResponse(message=f"Deleted category '{cat_name}'.")


@router.get("/brands", response_model=list[BrandOut])
def admin_list_brands(
    _staff: User = Depends(require_permission("catalog", "read")),
    db: Session = Depends(get_db),
) -> list[BrandOut]:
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


@router.post("/brands", response_model=BrandOut, status_code=status.HTTP_201_CREATED)
def admin_create_brand(
    payload: BrandCreateIn,
    staff: User = Depends(require_permission("catalog", "write")),
    db: Session = Depends(get_db),
) -> BrandOut:
    norm_slug = payload.slug.strip().lower()
    if db.scalar(select(Brand.id).where(func.lower(Brand.slug) == norm_slug)):
        raise HTTPException(status_code=409, detail="Brand slug already exists.")

    brand = Brand(
        id=f"brand-{uuid4().hex[:8]}",
        slug=norm_slug,
        name=payload.name.strip(),
        description=payload.description.strip() if payload.description else None,
        logo_url=payload.logo_url,
        website_url=payload.website_url,
    )
    db.add(brand)
    log_audit_event(
        db,
        actor=staff,
        action="brand.create",
        resource_type="Brand",
        resource_id=brand.id,
        summary=f"Created brand '{brand.name}'",
    )
    db.commit()
    db.refresh(brand)
    return BrandOut(
        id=brand.id,
        slug=brand.slug,
        name=brand.name,
        description=brand.description,
        logoUrl=brand.logo_url,
        websiteUrl=brand.website_url,
        activeProductCount=0,
    )


@router.patch("/brands/{brand_id}", response_model=BrandOut)
def admin_update_brand(
    brand_id: str,
    payload: BrandUpdateIn,
    staff: User = Depends(require_permission("catalog", "write")),
    db: Session = Depends(get_db),
) -> BrandOut:
    brand = db.get(Brand, brand_id)
    if not brand:
        raise HTTPException(status_code=404, detail="Brand not found.")

    if payload.slug is not None:
        norm = payload.slug.strip().lower()
        if db.scalar(
            select(Brand.id).where(
                func.lower(Brand.slug) == norm, Brand.id != brand_id
            )
        ):
            raise HTTPException(status_code=409, detail="Brand slug already exists.")
        brand.slug = norm
    if payload.name is not None:
        brand.name = payload.name.strip()
    if payload.description is not None:
        brand.description = payload.description.strip() or None
    if payload.logo_url is not None:
        brand.logo_url = payload.logo_url
    if payload.website_url is not None:
        brand.website_url = payload.website_url

    log_audit_event(
        db,
        actor=staff,
        action="brand.update",
        resource_type="Brand",
        resource_id=brand.id,
        summary=f"Updated brand '{brand.name}'",
    )
    db.commit()
    db.refresh(brand)
    cnt = (
        db.scalar(
            select(func.count(Product.id)).where(
                Product.brand_id == brand.id,
                Product.status == ProductStatus.ACTIVE.value,
            )
        )
        or 0
    )
    return BrandOut(
        id=brand.id,
        slug=brand.slug,
        name=brand.name,
        description=brand.description,
        logoUrl=brand.logo_url,
        websiteUrl=brand.website_url,
        activeProductCount=int(cnt),
    )


@router.delete("/brands/{brand_id}", response_model=MessageResponse)
def admin_delete_brand(
    brand_id: str,
    staff: User = Depends(require_permission("catalog", "write")),
    db: Session = Depends(get_db),
) -> MessageResponse:
    brand = db.get(Brand, brand_id)
    if not brand:
        raise HTTPException(status_code=404, detail="Brand not found.")

    has_products = db.scalar(select(Product.id).where(Product.brand_id == brand_id))
    if has_products:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot delete brand with assigned products.",
        )

    brand_name = brand.name
    db.delete(brand)
    log_audit_event(
        db,
        actor=staff,
        action="brand.delete",
        resource_type="Brand",
        resource_id=brand_id,
        summary=f"Deleted brand '{brand_name}'",
    )
    db.commit()
    return MessageResponse(message=f"Deleted brand '{brand_name}'.")
