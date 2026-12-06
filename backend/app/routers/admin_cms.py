from __future__ import annotations

from datetime import datetime, timezone
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.audit import log_audit_event
from app.core.database import get_db
from app.core.deps import require_permission
from app.models.content import Banner, CmsPage, Faq
from app.models.users import User
from app.schemas.admin_governance import (
    BannerIn,
    BannerUpdateIn,
    CmsPageIn,
    CmsPageUpdateIn,
    FaqIn,
    FaqUpdateIn,
)
from app.schemas.auth import MessageResponse
from app.schemas.storefront import BannerOut, CmsPageOut, FaqOut
from app.services.storefront_helpers import enum_str

router = APIRouter(prefix="/v1/admin/cms", tags=["Admin — CMS, Banners & FAQs"])


# ---------------------------------------------------------------------------
# CMS Pages CRUD
# ---------------------------------------------------------------------------


@router.get("/pages", response_model=list[CmsPageOut])
def admin_list_cms_pages(
    _staff: User = Depends(require_permission("cms", "read")),
    db: Session = Depends(get_db),
) -> list[CmsPageOut]:
    pages = db.scalars(select(CmsPage).order_by(CmsPage.title.asc())).all()
    return [
        CmsPageOut(
            id=p.id,
            slug=p.slug,
            title=p.title,
            summary=p.summary,
            body=p.body,
            isPublished=p.is_published,
            updatedAt=p.updated_at,
        )
        for p in pages
    ]


@router.post("/pages", response_model=CmsPageOut, status_code=status.HTTP_201_CREATED)
def admin_create_cms_page(
    payload: CmsPageIn,
    staff: User = Depends(require_permission("cms", "write")),
    db: Session = Depends(get_db),
) -> CmsPageOut:
    norm_slug = payload.slug.strip().lower()
    if db.scalar(select(CmsPage.id).where(func.lower(CmsPage.slug) == norm_slug)):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"CMS page slug '{norm_slug}' already exists.",
        )

    now = datetime.now(timezone.utc)
    page = CmsPage(
        id=f"cms-{uuid4().hex[:10]}",
        slug=norm_slug,
        title=payload.title.strip(),
        summary=payload.summary.strip(),
        body=payload.body.strip(),
        is_published=payload.is_published,
        updated_at=now,
    )
    db.add(page)
    log_audit_event(
        db,
        actor=staff,
        action="cms.page.create",
        resource_type="CmsPage",
        resource_id=page.id,
        summary=f"Created CMS page '{page.title}' (/pages/{page.slug})",
    )
    db.commit()
    db.refresh(page)
    return CmsPageOut(
        id=page.id,
        slug=page.slug,
        title=page.title,
        summary=page.summary,
        body=page.body,
        isPublished=page.is_published,
        updatedAt=page.updated_at,
    )


@router.patch("/pages/{page_id}", response_model=CmsPageOut)
def admin_update_cms_page(
    page_id: str,
    payload: CmsPageUpdateIn,
    staff: User = Depends(require_permission("cms", "write")),
    db: Session = Depends(get_db),
) -> CmsPageOut:
    page = db.get(CmsPage, page_id)
    if not page:
        raise HTTPException(status_code=404, detail="CMS page not found.")

    if payload.slug is not None:
        norm = payload.slug.strip().lower()
        if db.scalar(
            select(CmsPage.id).where(
                func.lower(CmsPage.slug) == norm, CmsPage.id != page_id
            )
        ):
            raise HTTPException(status_code=409, detail="CMS page slug already exists.")
        page.slug = norm
    if payload.title is not None:
        page.title = payload.title.strip()
    if payload.summary is not None:
        page.summary = payload.summary.strip()
    if payload.body is not None:
        page.body = payload.body.strip()
    if payload.is_published is not None:
        page.is_published = payload.is_published

    page.updated_at = datetime.now(timezone.utc)
    log_audit_event(
        db,
        actor=staff,
        action="cms.page.update",
        resource_type="CmsPage",
        resource_id=page.id,
        summary=f"Updated CMS page '{page.title}'",
    )
    db.commit()
    db.refresh(page)
    return CmsPageOut(
        id=page.id,
        slug=page.slug,
        title=page.title,
        summary=page.summary,
        body=page.body,
        isPublished=page.is_published,
        updatedAt=page.updated_at,
    )


@router.delete("/pages/{page_id}", response_model=MessageResponse)
def admin_delete_cms_page(
    page_id: str,
    staff: User = Depends(require_permission("cms", "write")),
    db: Session = Depends(get_db),
) -> MessageResponse:
    page = db.get(CmsPage, page_id)
    if not page:
        raise HTTPException(status_code=404, detail="CMS page not found.")
    title = page.title
    db.delete(page)
    log_audit_event(
        db,
        actor=staff,
        action="cms.page.delete",
        resource_type="CmsPage",
        resource_id=page_id,
        summary=f"Deleted CMS page '{title}'",
    )
    db.commit()
    return MessageResponse(message=f"Deleted CMS page '{title}'.")


# ---------------------------------------------------------------------------
# Promotional Banners CRUD
# ---------------------------------------------------------------------------


@router.get("/banners", response_model=list[BannerOut])
def admin_list_banners(
    _staff: User = Depends(require_permission("cms", "read")),
    db: Session = Depends(get_db),
) -> list[BannerOut]:
    banners = db.scalars(select(Banner).order_by(Banner.sort_order.asc())).all()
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


@router.post("/banners", response_model=BannerOut, status_code=status.HTTP_201_CREATED)
def admin_create_banner(
    payload: BannerIn,
    staff: User = Depends(require_permission("cms", "write")),
    db: Session = Depends(get_db),
) -> BannerOut:
    banner = Banner(
        id=f"ban-{uuid4().hex[:10]}",
        title=payload.title.strip(),
        subtitle=payload.subtitle.strip(),
        cta_label=payload.cta_label.strip(),
        cta_href=payload.cta_href.strip(),
        image_url=payload.image_url.strip(),
        placement=payload.placement,
        is_active=payload.is_active,
        sort_order=payload.sort_order,
    )
    db.add(banner)
    log_audit_event(
        db,
        actor=staff,
        action="cms.banner.create",
        resource_type="Banner",
        resource_id=banner.id,
        summary=f"Created storefront banner '{banner.title}'",
    )
    db.commit()
    db.refresh(banner)
    return BannerOut(
        id=banner.id,
        title=banner.title,
        subtitle=banner.subtitle,
        ctaLabel=banner.cta_label,
        ctaHref=banner.cta_href,
        imageUrl=banner.image_url,
        placement=enum_str(banner.placement),
        isActive=banner.is_active,
        sortOrder=banner.sort_order,
    )


@router.patch("/banners/{banner_id}", response_model=BannerOut)
def admin_update_banner(
    banner_id: str,
    payload: BannerUpdateIn,
    staff: User = Depends(require_permission("cms", "write")),
    db: Session = Depends(get_db),
) -> BannerOut:
    banner = db.get(Banner, banner_id)
    if not banner:
        raise HTTPException(status_code=404, detail="Banner not found.")

    if payload.title is not None:
        banner.title = payload.title.strip()
    if payload.subtitle is not None:
        banner.subtitle = payload.subtitle.strip()
    if payload.cta_label is not None:
        banner.cta_label = payload.cta_label.strip()
    if payload.cta_href is not None:
        banner.cta_href = payload.cta_href.strip()
    if payload.image_url is not None:
        banner.image_url = payload.image_url.strip()
    if payload.placement is not None:
        banner.placement = payload.placement
    if payload.is_active is not None:
        banner.is_active = payload.is_active
    if payload.sort_order is not None:
        banner.sort_order = payload.sort_order

    log_audit_event(
        db,
        actor=staff,
        action="cms.banner.update",
        resource_type="Banner",
        resource_id=banner.id,
        summary=f"Updated storefront banner '{banner.title}'",
    )
    db.commit()
    db.refresh(banner)
    return BannerOut(
        id=banner.id,
        title=banner.title,
        subtitle=banner.subtitle,
        ctaLabel=banner.cta_label,
        ctaHref=banner.cta_href,
        imageUrl=banner.image_url,
        placement=enum_str(banner.placement),
        isActive=banner.is_active,
        sortOrder=banner.sort_order,
    )


@router.delete("/banners/{banner_id}", response_model=MessageResponse)
def admin_delete_banner(
    banner_id: str,
    staff: User = Depends(require_permission("cms", "write")),
    db: Session = Depends(get_db),
) -> MessageResponse:
    banner = db.get(Banner, banner_id)
    if not banner:
        raise HTTPException(status_code=404, detail="Banner not found.")
    title = banner.title
    db.delete(banner)
    log_audit_event(
        db,
        actor=staff,
        action="cms.banner.delete",
        resource_type="Banner",
        resource_id=banner_id,
        summary=f"Deleted storefront banner '{title}'",
    )
    db.commit()
    return MessageResponse(message=f"Deleted banner '{title}'.")


# ---------------------------------------------------------------------------
# FAQs CRUD
# ---------------------------------------------------------------------------


@router.get("/faqs", response_model=list[FaqOut])
def admin_list_faqs(
    category: str | None = Query(default=None),
    _staff: User = Depends(require_permission("cms", "read")),
    db: Session = Depends(get_db),
) -> list[FaqOut]:
    stmt = select(Faq)
    if category and category != "all":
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


@router.post("/faqs", response_model=FaqOut, status_code=status.HTTP_201_CREATED)
def admin_create_faq(
    payload: FaqIn,
    staff: User = Depends(require_permission("cms", "write")),
    db: Session = Depends(get_db),
) -> FaqOut:
    faq = Faq(
        id=f"faq-{uuid4().hex[:10]}",
        category=payload.category.strip(),
        question=payload.question.strip(),
        answer=payload.answer.strip(),
        sort_order=payload.sort_order,
        is_published=payload.is_published,
    )
    db.add(faq)
    log_audit_event(
        db,
        actor=staff,
        action="cms.faq.create",
        resource_type="Faq",
        resource_id=faq.id,
        summary=f"Created FAQ ({faq.category}): {faq.question[:60]}",
    )
    db.commit()
    db.refresh(faq)
    return FaqOut(
        id=faq.id,
        category=faq.category,
        question=faq.question,
        answer=faq.answer,
        sortOrder=faq.sort_order,
        isPublished=faq.is_published,
    )


@router.patch("/faqs/{faq_id}", response_model=FaqOut)
def admin_update_faq(
    faq_id: str,
    payload: FaqUpdateIn,
    staff: User = Depends(require_permission("cms", "write")),
    db: Session = Depends(get_db),
) -> FaqOut:
    faq = db.get(Faq, faq_id)
    if not faq:
        raise HTTPException(status_code=404, detail="FAQ not found.")

    if payload.category is not None:
        faq.category = payload.category.strip()
    if payload.question is not None:
        faq.question = payload.question.strip()
    if payload.answer is not None:
        faq.answer = payload.answer.strip()
    if payload.sort_order is not None:
        faq.sort_order = payload.sort_order
    if payload.is_published is not None:
        faq.is_published = payload.is_published

    log_audit_event(
        db,
        actor=staff,
        action="cms.faq.update",
        resource_type="Faq",
        resource_id=faq.id,
        summary=f"Updated FAQ ({faq.category}): {faq.question[:60]}",
    )
    db.commit()
    db.refresh(faq)
    return FaqOut(
        id=faq.id,
        category=faq.category,
        question=faq.question,
        answer=faq.answer,
        sortOrder=faq.sort_order,
        isPublished=faq.is_published,
    )


@router.delete("/faqs/{faq_id}", response_model=MessageResponse)
def admin_delete_faq(
    faq_id: str,
    staff: User = Depends(require_permission("cms", "write")),
    db: Session = Depends(get_db),
) -> MessageResponse:
    faq = db.get(Faq, faq_id)
    if not faq:
        raise HTTPException(status_code=404, detail="FAQ not found.")
    q_preview = faq.question[:60]
    db.delete(faq)
    log_audit_event(
        db,
        actor=staff,
        action="cms.faq.delete",
        resource_type="Faq",
        resource_id=faq_id,
        summary=f"Deleted FAQ: {q_preview}",
    )
    db.commit()
    return MessageResponse(message="Deleted FAQ entry.")
