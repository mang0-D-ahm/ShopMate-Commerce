from __future__ import annotations

import csv
from datetime import datetime, timezone
import io
import math
import secrets
from typing import Any
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from sqlalchemy import Text, and_, cast, func, or_, select
from sqlalchemy.orm import Session

from app.core.audit import log_audit_event
from app.core.database import get_db
from app.core.deps import require_staff_roles
from app.core.pagination import decode_time_id_cursor, encode_cursor
from app.core.rbac import (
    ROLE_PERMISSIONS,
    get_permissions_for_role,
    mask_pii_for_role,
)
from app.core.security import encrypt_mfa_secret, generate_mfa_secret, hash_password
from app.models.enums import StaffRole, UserStatus, UserType
from app.models.orders import ShippingMethod
from app.models.system import AuditLog, StoreSettings
from app.models.users import User
from app.schemas.admin_governance import (
    AuditLogOut,
    InviteStaffIn,
    InviteStaffResponseOut,
    PaginatedAuditLogsOut,
    ShippingMethodIn,
    ShippingMethodUpdateIn,
    StaffMemberOut,
    StoreSettingsOut,
    UpdateStaffRoleIn,
    UpdateStaffStatusIn,
    UpdateStoreSettingsIn,
)
from app.schemas.auth import MessageResponse
from app.schemas.storefront import ShippingMethodOut
from app.services.storefront_helpers import enum_str

router = APIRouter(prefix="/v1/admin", tags=["Admin — Staff, Audit Logs & Settings"])

DEFAULT_STORE_CONFIG: dict[str, Any] = {
    "general": {
        "storeName": "ShopMate Commerce",
        "supportEmail": "support@shopmate.com",
        "timezone": "America/New_York",
        "currency": "USD",
        "announcementEnabled": True,
        "announcementText": "Free Express Upgrade on orders over $175 across all 50 US states.",
    },
    "checkout": {
        "defaultSimulatedPaymentMode": "auto_paid",
        "guestCheckoutEnabled": True,
        "returnWindowDays": 30,
        "noTax": True,
        "noPromos": True,
    },
    "security": {
        "minPasswordLength": 12,
        "staffMfaRequired": True,
        "customerSessionDays": 30,
        "staffSessionHours": 8,
        "ccpaExportEnabled": True,
    },
}


def _to_staff_out(user: User) -> StaffMemberOut:
    role_val = enum_str(user.staff_role or "")
    return StaffMemberOut(
        id=user.id,
        email=user.email,
        fullName=user.full_name,
        phone=user.phone,
        staffRole=role_val,
        status=enum_str(user.status),
        mfaEnabled=user.mfa_enabled,
        permissions=get_permissions_for_role(role_val),
        createdAt=user.created_at,
        lastLoginAt=user.last_login_at,
    )


def _count_other_active_super_admins(db: Session, exclude_id: str) -> int:
    cnt = db.scalar(
        select(func.count(User.id)).where(
            User.user_type == UserType.STAFF.value,
            User.staff_role == StaffRole.SUPER_ADMIN.value,
            User.status == UserStatus.ACTIVE.value,
            User.id != exclude_id,
        )
    )
    return int(cnt or 0)


# ---------------------------------------------------------------------------
# Staff & Roles (Strictly super_admin ONLY)
# ---------------------------------------------------------------------------


@router.get("/staff", response_model=list[StaffMemberOut])
def admin_list_staff(
    _staff: User = Depends(require_staff_roles("super_admin")),
    db: Session = Depends(get_db),
) -> list[StaffMemberOut]:
    users = db.scalars(
        select(User)
        .where(User.user_type == UserType.STAFF.value)
        .order_by(User.created_at.asc())
    ).all()
    return [_to_staff_out(u) for u in users]


@router.get("/staff/rbac-matrix")
def admin_get_rbac_matrix(
    _staff: User = Depends(require_staff_roles("super_admin")),
) -> dict[str, list[str]]:
    return {role: list(perms) for role, perms in ROLE_PERMISSIONS.items()}


@router.post(
    "/staff/invite",
    response_model=InviteStaffResponseOut,
    status_code=status.HTTP_201_CREATED,
)
def admin_invite_staff(
    payload: InviteStaffIn,
    staff: User = Depends(require_staff_roles("super_admin")),
    db: Session = Depends(get_db),
) -> InviteStaffResponseOut:
    norm_email = str(payload.email).strip().lower()
    if db.scalar(select(User.id).where(func.lower(User.email) == norm_email)):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A user with that email already exists.",
        )

    temp_password = f"SM-{secrets.token_urlsafe(12)}!9"
    full_name = f"{payload.first_name.strip()} {payload.last_name.strip()}".strip()
    now = datetime.now(timezone.utc)

    new_staff = User(
        id=f"staff-{uuid4().hex[:8]}",
        email=norm_email,
        full_name=full_name,
        user_type=UserType.STAFF.value,
        staff_role=payload.role,
        permissions=get_permissions_for_role(payload.role),
        status=UserStatus.INVITED.value,
        password_hash=hash_password(temp_password),
        mfa_enabled=False,
        mfa_secret=encrypt_mfa_secret(generate_mfa_secret()),
        created_at=now,
    )
    db.add(new_staff)
    log_audit_event(
        db,
        actor=staff,
        action="staff.invite",
        resource_type="UserProfile",
        resource_id=new_staff.id,
        summary=f"Invited {new_staff.full_name} ({new_staff.email}) as {payload.role}",
        metadata={"role": payload.role, "email": new_staff.email},
    )
    db.commit()
    db.refresh(new_staff)
    return InviteStaffResponseOut(
        staff=_to_staff_out(new_staff),
        temporaryPassword=temp_password,
    )


@router.patch("/staff/{staff_id}/role", response_model=StaffMemberOut)
def admin_update_staff_role(
    staff_id: str,
    payload: UpdateStaffRoleIn,
    request: Request,
    staff: User = Depends(require_staff_roles("super_admin")),
    db: Session = Depends(get_db),
) -> StaffMemberOut:
    target = db.scalar(
        select(User).where(
            User.id == staff_id, User.user_type == UserType.STAFF.value
        )
    )
    if not target:
        raise HTTPException(status_code=404, detail="Staff member not found.")

    curr_role = enum_str(target.staff_role or "")
    curr_status = enum_str(target.status)
    if (
        curr_role == StaffRole.SUPER_ADMIN.value
        and curr_status == UserStatus.ACTIVE.value
        and payload.role != StaffRole.SUPER_ADMIN.value
        and _count_other_active_super_admins(db, target.id) == 0
    ):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot demote the last active Super Admin.",
        )

    target.staff_role = payload.role
    target.permissions = get_permissions_for_role(payload.role)
    log_audit_event(
        db,
        actor=staff,
        action="staff.role_update",
        resource_type="UserProfile",
        resource_id=target.id,
        summary=f"Updated {target.email} role {curr_role} -> {payload.role}",
        metadata={"fromRole": curr_role, "toRole": payload.role},
        before={"staffRole": curr_role},
        after={"staffRole": payload.role},
        request=request,
    )
    db.commit()
    db.refresh(target)
    return _to_staff_out(target)


@router.patch("/staff/{staff_id}/status", response_model=StaffMemberOut)
def admin_update_staff_status(
    staff_id: str,
    payload: UpdateStaffStatusIn,
    staff: User = Depends(require_staff_roles("super_admin")),
    db: Session = Depends(get_db),
) -> StaffMemberOut:
    target = db.scalar(
        select(User).where(
            User.id == staff_id, User.user_type == UserType.STAFF.value
        )
    )
    if not target:
        raise HTTPException(status_code=404, detail="Staff member not found.")

    curr_role = enum_str(target.staff_role or "")
    curr_status = enum_str(target.status)
    if (
        curr_role == StaffRole.SUPER_ADMIN.value
        and curr_status == UserStatus.ACTIVE.value
        and payload.status != UserStatus.ACTIVE.value
        and _count_other_active_super_admins(db, target.id) == 0
    ):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot suspend the last active Super Admin.",
        )

    target.status = payload.status
    log_audit_event(
        db,
        actor=staff,
        action="staff.status_update",
        resource_type="UserProfile",
        resource_id=target.id,
        summary=f"Changed staff {target.email} status {curr_status} -> {payload.status}",
        metadata={"fromStatus": curr_status, "toStatus": payload.status},
    )
    db.commit()
    db.refresh(target)
    return _to_staff_out(target)


@router.post("/staff/{staff_id}/reset-mfa", response_model=StaffMemberOut)
def admin_reset_staff_mfa(
    staff_id: str,
    staff: User = Depends(require_staff_roles("super_admin")),
    db: Session = Depends(get_db),
) -> StaffMemberOut:
    target = db.scalar(
        select(User).where(
            User.id == staff_id, User.user_type == UserType.STAFF.value
        )
    )
    if not target:
        raise HTTPException(status_code=404, detail="Staff member not found.")

    target.mfa_enabled = False
    target.mfa_secret = encrypt_mfa_secret(generate_mfa_secret())
    log_audit_event(
        db,
        actor=staff,
        action="staff.mfa_reset",
        resource_type="UserProfile",
        resource_id=target.id,
        summary=f"Reset TOTP MFA enrollment for {target.email}",
    )
    db.commit()
    db.refresh(target)
    return _to_staff_out(target)


# ---------------------------------------------------------------------------
# Append-Only Audit Logs (Read-only for super_admin, store_manager, analyst)
# ---------------------------------------------------------------------------


def _build_audit_log_stmt(
    q: str | None,
    resource_type: str | None,
    actor_role: str | None,
):
    stmt = select(AuditLog)
    if resource_type and resource_type != "all":
        stmt = stmt.where(
            func.lower(AuditLog.entity_type) == resource_type.strip().lower()
        )
    if actor_role and actor_role != "all":
        stmt = stmt.where(AuditLog.actor_role == actor_role.strip())
    if q and q.strip():
        pat = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                AuditLog.action.ilike(pat),
                AuditLog.summary.ilike(pat),
                AuditLog.actor_name.ilike(pat),
                AuditLog.entity_id.ilike(pat),
                cast(AuditLog.metadata_json, Text).ilike(pat),
            )
        )
    return stmt


def _query_filtered_audit_logs(
    db: Session,
    q: str | None,
    resource_type: str | None,
    actor_role: str | None,
) -> list[AuditLog]:
    stmt = _build_audit_log_stmt(q, resource_type, actor_role)
    return db.scalars(stmt.order_by(AuditLog.created_at.desc(), AuditLog.id.desc())).all()


@router.get("/audit-logs", response_model=PaginatedAuditLogsOut)
def admin_list_audit_logs(
    q: str | None = Query(default=None),
    resource_type: str | None = Query(default=None),
    actor_role: str | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=100),
    cursor: str | None = Query(default=None),
    limit: int | None = Query(default=None, ge=1, le=100),
    staff: User = Depends(
        require_staff_roles("super_admin", "store_manager", "analyst")
    ),
    db: Session = Depends(get_db),
) -> PaginatedAuditLogsOut:
    base_stmt = _build_audit_log_stmt(q, resource_type, actor_role)
    total = int(
        db.scalar(select(func.count()).select_from(base_stmt.subquery())) or 0
    )
    eff_size = limit if limit is not None else page_size
    total_pages = math.ceil(total / eff_size) if total > 0 else 0

    if cursor is not None:
        c_dt, c_id = decode_time_id_cursor(cursor)
        paged_stmt = base_stmt.where(
            or_(
                AuditLog.created_at < c_dt,
                and_(AuditLog.created_at == c_dt, AuditLog.id < c_id),
            )
        )
        rows = db.scalars(
            paged_stmt.order_by(AuditLog.created_at.desc(), AuditLog.id.desc()).limit(
                eff_size + 1
            )
        ).all()
        has_more = len(rows) > eff_size
        page_items = rows[:eff_size]
    else:
        offset = (page - 1) * eff_size
        rows = db.scalars(
            base_stmt.order_by(AuditLog.created_at.desc(), AuditLog.id.desc())
            .offset(offset)
            .limit(eff_size + 1)
        ).all()
        has_more = len(rows) > eff_size
        page_items = rows[:eff_size]

    next_cursor = (
        encode_cursor(
            {"ts": page_items[-1].created_at.isoformat(), "id": page_items[-1].id}
        )
        if has_more and page_items
        else None
    )

    role_val = enum_str(staff.staff_role)
    out_items = [
        AuditLogOut(
            id=log.id,
            actorId=log.actor_id,
            actorName=log.actor_name,
            actorRole=log.actor_role,
            action=log.action,
            entityType=log.entity_type,
            entityId=log.entity_id,
            summary=log.summary,
            metadata=mask_pii_for_role(role_val, log.metadata_json)
            if log.metadata_json is not None
            else None,
            beforeJson=mask_pii_for_role(role_val, log.before_json)
            if log.before_json is not None
            else None,
            afterJson=mask_pii_for_role(role_val, log.after_json)
            if log.after_json is not None
            else None,
            ipAddress=log.ip_address,
            userAgent=log.user_agent,
            createdAt=log.created_at,
        )
        for log in page_items
    ]
    return PaginatedAuditLogsOut(
        items=out_items,
        total=total,
        page=page,
        pageSize=eff_size,
        totalPages=total_pages,
        nextCursor=next_cursor,
    )


@router.get("/audit-logs/export.csv")
def admin_export_audit_logs_csv(
    q: str | None = Query(default=None),
    resource_type: str | None = Query(default=None),
    actor_role: str | None = Query(default=None),
    staff: User = Depends(
        require_staff_roles("super_admin", "store_manager", "analyst")
    ),
    db: Session = Depends(get_db),
) -> Response:
    logs = _query_filtered_audit_logs(db, q, resource_type, actor_role)
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        ["Timestamp (UTC)", "Actor", "Role", "Action", "Resource Type", "Resource ID", "Summary"]
    )
    for log in logs:
        writer.writerow(
            [
                log.created_at.astimezone(timezone.utc).isoformat(),
                log.actor_name,
                log.actor_role,
                log.action,
                log.entity_type,
                log.entity_id,
                log.summary,
            ]
        )
    return Response(
        content=buf.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": 'attachment; filename="shopmate-audit-logs.csv"'
        },
    )


# ---------------------------------------------------------------------------
# Store Settings & Shipping Methods (Strictly super_admin ONLY)
# ---------------------------------------------------------------------------


def _get_or_init_store_settings(db: Session) -> StoreSettings:
    singleton = db.get(StoreSettings, "default")
    if singleton is None:
        singleton = StoreSettings(
            id="default",
            config=dict(DEFAULT_STORE_CONFIG),
            updated_at=datetime.now(timezone.utc),
        )
        db.add(singleton)
        db.flush()
    return singleton


def _serialize_store_settings(
    db: Session, singleton: StoreSettings
) -> StoreSettingsOut:
    cfg = singleton.config or {}
    general = {**DEFAULT_STORE_CONFIG["general"], **cfg.get("general", {})}
    checkout = {
        **DEFAULT_STORE_CONFIG["checkout"],
        **cfg.get("checkout", {}),
        "noTax": True,
        "noPromos": True,
    }
    security = {**DEFAULT_STORE_CONFIG["security"], **cfg.get("security", {})}

    methods = db.scalars(
        select(ShippingMethod).order_by(ShippingMethod.price_cents.asc())
    ).all()
    method_dicts = [
        ShippingMethodOut(
            id=m.id,
            name=m.name,
            carrier=enum_str(m.carrier),
            estimatedDays=m.estimated_days,
            priceCents=m.price_cents,
            description=m.description,
            isActive=m.is_active,
        ).model_dump(by_alias=True)
        for m in methods
    ]

    return StoreSettingsOut(
        general=general,
        checkout=checkout,
        security=security,
        shippingMethods=method_dicts,
        updatedAt=singleton.updated_at,
    )


@router.get("/settings", response_model=StoreSettingsOut)
def admin_get_settings(
    _staff: User = Depends(require_staff_roles("super_admin")),
    db: Session = Depends(get_db),
) -> StoreSettingsOut:
    singleton = _get_or_init_store_settings(db)
    return _serialize_store_settings(db, singleton)


@router.patch("/settings", response_model=StoreSettingsOut)
def admin_update_settings(
    payload: UpdateStoreSettingsIn,
    request: Request,
    staff: User = Depends(require_staff_roles("super_admin")),
    db: Session = Depends(get_db),
) -> StoreSettingsOut:
    singleton = _get_or_init_store_settings(db)
    before_cfg = dict(singleton.config or DEFAULT_STORE_CONFIG)
    next_cfg = dict(before_cfg)
    updated_sections: list[str] = []

    if payload.general is not None:
        next_cfg["general"] = payload.general.model_dump(by_alias=True)
        updated_sections.append("general")
    if payload.checkout is not None:
        checkout_dict = payload.checkout.model_dump(by_alias=True)
        checkout_dict["noTax"] = True
        checkout_dict["noPromos"] = True
        next_cfg["checkout"] = checkout_dict
        updated_sections.append("checkout")
    if payload.security is not None:
        next_cfg["security"] = payload.security.model_dump(by_alias=True)
        updated_sections.append("security")

    singleton.config = next_cfg
    singleton.updated_at = datetime.now(timezone.utc)

    log_audit_event(
        db,
        actor=staff,
        action="settings.update",
        resource_type="Settings",
        resource_id="default",
        summary=f"Updated store settings ({', '.join(updated_sections) or 'no-op'})",
        metadata={"sections": ", ".join(updated_sections)},
        before=before_cfg,
        after=next_cfg,
        request=request,
    )
    db.commit()
    db.refresh(singleton)
    return _serialize_store_settings(db, singleton)


@router.get("/settings/shipping-methods", response_model=list[ShippingMethodOut])
def admin_list_shipping_methods(
    _staff: User = Depends(require_staff_roles("super_admin")),
    db: Session = Depends(get_db),
) -> list[ShippingMethodOut]:
    methods = db.scalars(
        select(ShippingMethod).order_by(ShippingMethod.price_cents.asc())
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


@router.post(
    "/settings/shipping-methods",
    response_model=ShippingMethodOut,
    status_code=status.HTTP_201_CREATED,
)
def admin_create_shipping_method(
    payload: ShippingMethodIn,
    staff: User = Depends(require_staff_roles("super_admin")),
    db: Session = Depends(get_db),
) -> ShippingMethodOut:
    method = ShippingMethod(
        id=f"ship-{uuid4().hex[:8]}",
        name=payload.name.strip(),
        carrier=payload.carrier,
        estimated_days=payload.estimated_days.strip(),
        price_cents=payload.price_cents,
        description=payload.description.strip() if payload.description else None,
        is_active=payload.is_active,
    )
    db.add(method)
    log_audit_event(
        db,
        actor=staff,
        action="shipping_method.create",
        resource_type="Settings",
        resource_id=method.id,
        summary=f"Added shipping method '{method.name}' ({payload.carrier}, {payload.price_cents} cents)",
    )
    db.commit()
    db.refresh(method)
    return ShippingMethodOut(
        id=method.id,
        name=method.name,
        carrier=enum_str(method.carrier),
        estimatedDays=method.estimated_days,
        priceCents=method.price_cents,
        description=method.description,
        isActive=method.is_active,
    )


@router.patch("/settings/shipping-methods/{method_id}", response_model=ShippingMethodOut)
def admin_update_shipping_method(
    method_id: str,
    payload: ShippingMethodUpdateIn,
    staff: User = Depends(require_staff_roles("super_admin")),
    db: Session = Depends(get_db),
) -> ShippingMethodOut:
    method = db.get(ShippingMethod, method_id)
    if not method:
        raise HTTPException(status_code=404, detail="Shipping method not found.")

    if payload.name is not None:
        method.name = payload.name.strip()
    if payload.carrier is not None:
        method.carrier = payload.carrier
    if payload.estimated_days is not None:
        method.estimated_days = payload.estimated_days.strip()
    if payload.price_cents is not None:
        method.price_cents = payload.price_cents
    if payload.description is not None:
        method.description = payload.description.strip() or None
    if payload.is_active is not None:
        method.is_active = payload.is_active

    log_audit_event(
        db,
        actor=staff,
        action="shipping_method.update",
        resource_type="Settings",
        resource_id=method.id,
        summary=f"Updated shipping method '{method.name}'",
    )
    db.commit()
    db.refresh(method)
    return ShippingMethodOut(
        id=method.id,
        name=method.name,
        carrier=enum_str(method.carrier),
        estimatedDays=method.estimated_days,
        priceCents=method.price_cents,
        description=method.description,
        isActive=method.is_active,
    )


@router.delete(
    "/settings/shipping-methods/{method_id}", response_model=MessageResponse
)
def admin_delete_shipping_method(
    method_id: str,
    staff: User = Depends(require_staff_roles("super_admin")),
    db: Session = Depends(get_db),
) -> MessageResponse:
    method = db.get(ShippingMethod, method_id)
    if not method:
        raise HTTPException(status_code=404, detail="Shipping method not found.")

    method_name = method.name
    db.delete(method)
    log_audit_event(
        db,
        actor=staff,
        action="shipping_method.delete",
        resource_type="Settings",
        resource_id=method_id,
        summary=f"Deleted shipping method '{method_name}'",
    )
    db.commit()
    return MessageResponse(message=f"Deleted shipping method '{method_name}'.")
