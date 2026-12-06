from datetime import datetime, timedelta, timezone
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.core.audit import extract_client_meta, log_audit_event
from app.core.config import settings
from app.core.database import get_db
from app.core.deps import get_current_staff, require_staff_roles
from app.core.rate_limit import login_rate_limit
from app.core.rbac import get_permissions_for_role
from app.core.security import (
    MFA_ENC_PREFIX,
    STAFF_REFRESH_COOKIE_NAME,
    TokenValidationError,
    build_totp_uri,
    clear_staff_refresh_cookie,
    clear_staff_session_cookie,
    create_mfa_challenge_token,
    create_staff_token,
    decode_mfa_challenge_token,
    decrypt_mfa_secret,
    encrypt_mfa_secret,
    generate_mfa_secret,
    generate_opaque_token,
    hash_token,
    set_csrf_cookie,
    set_staff_refresh_cookie,
    set_staff_session_cookie,
    verify_password,
    verify_totp_code,
)
from app.models.account import AuthSession
from app.models.enums import UserStatus, UserType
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

MAX_FAILED_LOGIN_ATTEMPTS = 5
LOCKOUT_MINUTES = 15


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


def _issue_staff_cookies_and_session(
    db: Session,
    *,
    user: User,
    request: Request,
    response: Response,
) -> None:
    now = datetime.now(timezone.utc)
    raw_refresh = generate_opaque_token()
    ip_addr, user_agent = extract_client_meta(request)

    db.add(
        AuthSession(
            id=f"asess-{uuid4().hex[:12]}",
            user_id=user.id,
            realm="staff",
            token_family_id=uuid4(),
            refresh_token_hash=hash_token(raw_refresh),
            replaced_by_id=None,
            revoked_at=None,
            expires_at=now + timedelta(hours=settings.STAFF_REFRESH_TTL_HOURS),
            ip_address=ip_addr,
            user_agent=user_agent,
            created_at=now,
        )
    )
    db.commit()

    staff_token = create_staff_token(user.id, user.email, user.staff_role or "")
    set_staff_session_cookie(response, staff_token)
    set_staff_refresh_cookie(response, raw_refresh)
    set_csrf_cookie(response)


@router.post(
    "/login",
    response_model=StaffMfaChallengeResponse,
    dependencies=[Depends(login_rate_limit)],
)
def login_staff_step1(
    payload: LoginRequest,
    db: Session = Depends(get_db),
) -> StaffMfaChallengeResponse:
    now = datetime.now(timezone.utc)
    normalized_email = str(payload.email).strip().lower()
    user = db.scalar(select(User).where(func.lower(User.email) == normalized_email))

    if user and user.locked_until is not None:
        if user.locked_until > now:
            retry_after = max(1, int((user.locked_until - now).total_seconds()))
            raise HTTPException(
                status_code=status.HTTP_423_LOCKED,
                detail="Account temporarily locked due to repeated failed login attempts.",
                headers={"Retry-After": str(retry_after)},
            )
        user.locked_until = None
        user.failed_login_attempts = 0

    if not user or not verify_password(payload.password, user.password_hash):
        if user:
            user.failed_login_attempts = (user.failed_login_attempts or 0) + 1
            if user.failed_login_attempts >= MAX_FAILED_LOGIN_ATTEMPTS:
                user.locked_until = now + timedelta(minutes=LOCKOUT_MINUTES)
                db.commit()
                raise HTTPException(
                    status_code=status.HTTP_423_LOCKED,
                    detail="Account locked for 15 minutes after 5 failed login attempts.",
                    headers={"Retry-After": str(LOCKOUT_MINUTES * 60)},
                )
            db.commit()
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

    user.failed_login_attempts = 0
    user.locked_until = None

    if not user.mfa_secret:
        user.mfa_secret = encrypt_mfa_secret(generate_mfa_secret())
    elif not user.mfa_secret.startswith(MFA_ENC_PREFIX):
        # Lazily encrypt legacy plaintext MFA secret at rest
        user.mfa_secret = encrypt_mfa_secret(user.mfa_secret)

    db.commit()
    db.refresh(user)

    mfa_setup_required = not user.mfa_enabled
    plain_secret = decrypt_mfa_secret(user.mfa_secret) or ""
    otpauth_uri = (
        build_totp_uri(user.email, plain_secret) if mfa_setup_required else None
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
    request: Request,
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
    if user.mfa_secret and not user.mfa_secret.startswith(MFA_ENC_PREFIX):
        user.mfa_secret = encrypt_mfa_secret(user.mfa_secret)
    user.last_login_at = now

    perms = get_permissions_for_role(user.staff_role)
    log_audit_event(
        db,
        actor=user,
        action="auth.staff.login",
        resource_type="UserProfile",
        resource_id=user.id,
        summary=f"Staff MFA login verified for {user.email}",
        metadata={"role": user.staff_role, "mfaVerified": True},
        request=request,
    )
    _issue_staff_cookies_and_session(
        db, user=user, request=request, response=response
    )
    db.refresh(user)

    return StaffSessionResponse(
        user=_to_staff_response(user, perms),
        role=user.staff_role,
        mfaVerified=True,
        permissions=perms,
    )


@router.post("/refresh", response_model=StaffSessionResponse)
def refresh_staff_session(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> StaffSessionResponse:
    raw_refresh = request.cookies.get(STAFF_REFRESH_COOKIE_NAME)
    if not raw_refresh:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing staff refresh token.",
        )

    now = datetime.now(timezone.utc)
    sess = db.scalar(
        select(AuthSession).where(
            AuthSession.refresh_token_hash == hash_token(raw_refresh),
            AuthSession.realm == "staff",
        )
    )
    if not sess:
        clear_staff_session_cookie(response)
        clear_staff_refresh_cookie(response)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid staff refresh token.",
        )

    if sess.revoked_at is not None or sess.replaced_by_id is not None:
        db.execute(
            update(AuthSession)
            .where(
                AuthSession.token_family_id == sess.token_family_id,
                AuthSession.revoked_at.is_(None),
            )
            .values(revoked_at=now)
        )
        db.commit()
        clear_staff_session_cookie(response)
        clear_staff_refresh_cookie(response)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh token reuse detected. Session family revoked.",
        )

    if sess.expires_at <= now:
        sess.revoked_at = now
        db.commit()
        clear_staff_session_cookie(response)
        clear_staff_refresh_cookie(response)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Staff refresh token expired.",
        )

    user = db.get(User, sess.user_id)
    if (
        not user
        or user.user_type != UserType.STAFF.value
        or user.status != UserStatus.ACTIVE.value
        or not user.staff_role
    ):
        sess.revoked_at = now
        db.commit()
        clear_staff_session_cookie(response)
        clear_staff_refresh_cookie(response)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Staff account is no longer active.",
        )

    new_raw = generate_opaque_token()
    ip_addr, user_agent = extract_client_meta(request)
    new_sess = AuthSession(
        id=f"asess-{uuid4().hex[:12]}",
        user_id=user.id,
        realm="staff",
        token_family_id=sess.token_family_id,
        refresh_token_hash=hash_token(new_raw),
        replaced_by_id=None,
        revoked_at=None,
        expires_at=now + timedelta(hours=settings.STAFF_REFRESH_TTL_HOURS),
        ip_address=ip_addr,
        user_agent=user_agent,
        created_at=now,
    )
    db.add(new_sess)
    db.flush()

    sess.revoked_at = now
    sess.replaced_by_id = new_sess.id
    db.commit()

    staff_token = create_staff_token(user.id, user.email, user.staff_role)
    set_staff_session_cookie(response, staff_token)
    set_staff_refresh_cookie(response, new_raw)
    set_csrf_cookie(response)

    perms = get_permissions_for_role(user.staff_role)
    return StaffSessionResponse(
        user=_to_staff_response(user, perms),
        role=user.staff_role,
        mfaVerified=True,
        permissions=perms,
    )


@router.post("/logout", response_model=MessageResponse)
def logout_staff(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> MessageResponse:
    raw_refresh = request.cookies.get(STAFF_REFRESH_COOKIE_NAME)
    if raw_refresh:
        now = datetime.now(timezone.utc)
        sess = db.scalar(
            select(AuthSession).where(
                AuthSession.refresh_token_hash == hash_token(raw_refresh),
                AuthSession.realm == "staff",
                AuthSession.revoked_at.is_(None),
            )
        )
        if sess:
            sess.revoked_at = now
            db.commit()

    clear_staff_session_cookie(response)
    clear_staff_refresh_cookie(response)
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
