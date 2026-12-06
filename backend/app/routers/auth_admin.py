from datetime import datetime, timezone
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.deps import get_current_staff, require_staff_roles
from app.core.rbac import get_permissions_for_role
from app.core.security import (
    TokenValidationError,
    build_totp_uri,
    clear_staff_session_cookie,
    create_mfa_challenge_token,
    create_staff_token,
    decode_mfa_challenge_token,
    generate_mfa_secret,
    set_staff_session_cookie,
    verify_password,
    verify_totp_code,
)
from app.models.enums import UserStatus, UserType
from app.models.system import AuditLog
from app.models.users import User
from app.schemas.auth import (
    LoginRequest,
    MessageResponse,
    StaffMfaChallengeResponse,
    StaffMfaVerifyRequest,
    StaffSessionResponse,
    StaffUserResponse,
)

router = APIRouter(prefix="/v1/auth/admin", tags=["Admin Auth & RBAC"])


def _to_staff_response(user: User, permissions: list[str]) -> StaffUserResponse:
    return StaffUserResponse(
        id=user.id,
        email=user.email,
        fullName=user.full_name,
        phone=user.phone,
        userType=user.user_type,
        staffRole=user.staff_role or "",
        status=user.status,
        mfaEnabled=user.mfa_enabled,
        permissions=permissions,
        createdAt=user.created_at,
        lastLoginAt=user.last_login_at,
    )


@router.post("/login", response_model=StaffMfaChallengeResponse)
def login_staff_step1(
    payload: LoginRequest,
    db: Session = Depends(get_db),
) -> StaffMfaChallengeResponse:
    normalized_email = str(payload.email).strip().lower()
    user = db.scalar(select(User).where(func.lower(User.email) == normalized_email))
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid staff email or password.",
        )

    if user.user_type != UserType.STAFF.value or not user.staff_role:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Customer accounts cannot sign in to the Admin Portal.",
        )

    if user.status != UserStatus.ACTIVE.value:
        status_val = getattr(user.status, "value", user.status)
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Staff account is {status_val}.",
        )

    if not user.mfa_secret:
        user.mfa_secret = generate_mfa_secret()
        db.commit()
        db.refresh(user)

    mfa_setup_required = not user.mfa_enabled
    otpauth_uri = (
        build_totp_uri(user.email, user.mfa_secret) if mfa_setup_required else None
    )
    challenge_token = create_mfa_challenge_token(user.id, user.email)

    return StaffMfaChallengeResponse(
        mfaRequired=True,
        mfaSetupRequired=mfa_setup_required,
        challengeToken=challenge_token,
        otpauthUri=otpauth_uri,
        staffEmail=user.email,
    )


@router.post("/mfa/verify", response_model=StaffSessionResponse)
def verify_staff_mfa_step2(
    payload: StaffMfaVerifyRequest,
    response: Response,
    db: Session = Depends(get_db),
) -> StaffSessionResponse:
    try:
        claims = decode_mfa_challenge_token(payload.challenge_token)
    except TokenValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=str(exc),
        ) from exc

    user = db.get(User, claims["sub"])
    if not user or user.user_type != UserType.STAFF.value or not user.staff_role:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Staff account not found for challenge token.",
        )

    if user.status != UserStatus.ACTIVE.value:
        status_val = getattr(user.status, "value", user.status)
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Staff account is {status_val}.",
        )

    if not verify_totp_code(user.mfa_secret, payload.code):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid 6-digit TOTP authenticator code.",
        )

    now = datetime.now(timezone.utc)
    if not user.mfa_enabled:
        user.mfa_enabled = True
    user.last_login_at = now

    perms = get_permissions_for_role(user.staff_role)
    db.add(
        AuditLog(
            id=f"aud-login-{uuid4().hex[:10]}",
            actor_id=user.id,
            actor_name=user.full_name,
            actor_role=user.staff_role,
            action="auth.staff.login",
            entity_type="UserProfile",
            entity_id=user.id,
            summary=f"Staff MFA login verified for {user.email}",
            metadata_json={"role": user.staff_role, "mfaVerified": True},
            created_at=now,
        )
    )
    db.commit()
    db.refresh(user)

    staff_token = create_staff_token(user.id, user.email, user.staff_role)
    set_staff_session_cookie(response, staff_token)

    return StaffSessionResponse(
        user=_to_staff_response(user, perms),
        role=user.staff_role,
        mfaVerified=True,
        permissions=perms,
    )


@router.post("/logout", response_model=MessageResponse)
def logout_staff(response: Response) -> MessageResponse:
    clear_staff_session_cookie(response)
    return MessageResponse(message="Signed out of Staff session.")


@router.get("/me", response_model=StaffSessionResponse)
def get_staff_me(
    staff: User = Depends(get_current_staff),
) -> StaffSessionResponse:
    perms = get_permissions_for_role(staff.staff_role)
    return StaffSessionResponse(
        user=_to_staff_response(staff, perms),
        role=staff.staff_role or "",
        mfaVerified=True,
        permissions=perms,
    )


@router.get("/rbac-check/super-admin")
def check_super_admin_access(
    staff: User = Depends(require_staff_roles("super_admin")),
) -> dict[str, object]:
    return {
        "ok": True,
        "staffId": staff.id,
        "role": staff.staff_role,
    }
