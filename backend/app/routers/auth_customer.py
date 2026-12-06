from datetime import datetime, timedelta, timezone
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.core.audit import extract_client_meta
from app.core.config import settings
from app.core.database import get_db
from app.core.deps import get_current_customer
from app.core.rate_limit import login_rate_limit
from app.core.security import (
    CUSTOMER_REFRESH_COOKIE_NAME,
    clear_customer_refresh_cookie,
    clear_customer_session_cookie,
    create_customer_token,
    generate_opaque_token,
    hash_password,
    hash_token,
    set_csrf_cookie,
    set_customer_refresh_cookie,
    set_customer_session_cookie,
    validate_password_strength,
    verify_password,
)
from app.models.account import AuthActionToken, AuthSession
from app.models.enums import UserStatus, UserType
from app.models.users import User
from app.schemas.auth import (
    ChangePasswordRequest,
    CsrfTokenResponse,
    CustomerProfileUpdateRequest,
    CustomerRegisterRequest,
    CustomerSessionResponse,
    CustomerUserResponse,
    ForgotPasswordRequest,
    ForgotPasswordResponse,
    LoginRequest,
    MessageResponse,
    ResetPasswordRequest,
    VerifyEmailRequest,
)

router = APIRouter(prefix="/v1/auth/customer", tags=["Customer Auth"])
csrf_router = APIRouter(prefix="/v1/auth", tags=["Auth Security"])

MAX_FAILED_LOGIN_ATTEMPTS = 5
LOCKOUT_MINUTES = 15


def _to_customer_response(user: User) -> CustomerUserResponse:
    return CustomerUserResponse(
        id=user.id,
        email=user.email,
        fullName=user.full_name,
        phone=user.phone,
        avatarUrl=user.avatar_url,
        userType=user.user_type,
        status=user.status,
        emailVerifiedAt=user.email_verified_at,
        createdAt=user.created_at,
        lastLoginAt=user.last_login_at,
    )


def _issue_customer_cookies_and_session(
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
            realm="customer",
            token_family_id=uuid4(),
            refresh_token_hash=hash_token(raw_refresh),
            replaced_by_id=None,
            revoked_at=None,
            expires_at=now + timedelta(days=settings.CUSTOMER_REFRESH_TTL_DAYS),
            ip_address=ip_addr,
            user_agent=user_agent,
            created_at=now,
        )
    )
    db.commit()

    access_token = create_customer_token(user.id, user.email)
    set_customer_session_cookie(response, access_token)
    set_customer_refresh_cookie(response, raw_refresh)
    set_csrf_cookie(response)


@csrf_router.get("/csrf", response_model=CsrfTokenResponse)
def get_csrf_token(request: Request, response: Response) -> CsrfTokenResponse:
    existing = request.cookies.get("csrf_token")
    token = set_csrf_cookie(response, existing or None)
    return CsrfTokenResponse(csrfToken=token)


@router.post(
    "/register",
    response_model=CustomerSessionResponse,
    status_code=status.HTTP_201_CREATED,
)
def register_customer(
    payload: CustomerRegisterRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> CustomerSessionResponse:
    try:
        validate_password_strength(payload.password)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc

    normalized_email = str(payload.email).strip().lower()
    existing = db.scalar(
        select(User).where(func.lower(User.email) == normalized_email)
    )
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with that email address already exists.",
        )

    now = datetime.now(timezone.utc)
    full_name = f"{payload.first_name.strip()} {payload.last_name.strip()}".strip()
    user = User(
        id=f"cust-{uuid4().hex[:10]}",
        email=normalized_email,
        full_name=full_name,
        user_type=UserType.CUSTOMER.value,
        staff_role=None,
        permissions=[],
        status=UserStatus.ACTIVE.value,
        password_hash=hash_password(payload.password),
        mfa_enabled=False,
        mfa_secret=None,
        failed_login_attempts=0,
        created_at=now,
        last_login_at=now,
    )
    db.add(user)
    db.flush()

    _issue_customer_cookies_and_session(
        db, user=user, request=request, response=response
    )
    db.refresh(user)
    return CustomerSessionResponse(user=_to_customer_response(user))


@router.post(
    "/login",
    response_model=CustomerSessionResponse,
    dependencies=[Depends(login_rate_limit)],
)
def login_customer(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> CustomerSessionResponse:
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
            detail="Invalid email or password.",
        )

    if user.user_type != UserType.CUSTOMER.value:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Staff accounts cannot sign in via the Customer Portal.",
        )

    if user.status != UserStatus.ACTIVE.value:
        status_val = getattr(user.status, "value", user.status)
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Account is {status_val}. Please contact support.",
        )

    user.failed_login_attempts = 0
    user.locked_until = None
    user.last_login_at = now
    _issue_customer_cookies_and_session(
        db, user=user, request=request, response=response
    )
    db.refresh(user)
    return CustomerSessionResponse(user=_to_customer_response(user))


@router.post("/refresh", response_model=CustomerSessionResponse)
def refresh_customer_session(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> CustomerSessionResponse:
    raw_refresh = request.cookies.get(CUSTOMER_REFRESH_COOKIE_NAME)
    if not raw_refresh:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing customer refresh token.",
        )

    now = datetime.now(timezone.utc)
    sess = db.scalar(
        select(AuthSession).where(
            AuthSession.refresh_token_hash == hash_token(raw_refresh),
            AuthSession.realm == "customer",
        )
    )
    if not sess:
        clear_customer_session_cookie(response)
        clear_customer_refresh_cookie(response)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid customer refresh token.",
        )

    # Refresh token reuse detection -> revoke entire token family immediately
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
        clear_customer_session_cookie(response)
        clear_customer_refresh_cookie(response)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh token reuse detected. Session family revoked.",
        )

    if sess.expires_at <= now:
        sess.revoked_at = now
        db.commit()
        clear_customer_session_cookie(response)
        clear_customer_refresh_cookie(response)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Customer refresh token expired.",
        )

    user = db.get(User, sess.user_id)
    if (
        not user
        or user.user_type != UserType.CUSTOMER.value
        or user.status != UserStatus.ACTIVE.value
    ):
        sess.revoked_at = now
        db.commit()
        clear_customer_session_cookie(response)
        clear_customer_refresh_cookie(response)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Customer account is no longer active.",
        )

    new_raw = generate_opaque_token()
    ip_addr, user_agent = extract_client_meta(request)
    new_sess = AuthSession(
        id=f"asess-{uuid4().hex[:12]}",
        user_id=user.id,
        realm="customer",
        token_family_id=sess.token_family_id,
        refresh_token_hash=hash_token(new_raw),
        replaced_by_id=None,
        revoked_at=None,
        expires_at=now + timedelta(days=settings.CUSTOMER_REFRESH_TTL_DAYS),
        ip_address=ip_addr,
        user_agent=user_agent,
        created_at=now,
    )
    db.add(new_sess)
    db.flush()

    sess.revoked_at = now
    sess.replaced_by_id = new_sess.id
    db.commit()

    access_token = create_customer_token(user.id, user.email)
    set_customer_session_cookie(response, access_token)
    set_customer_refresh_cookie(response, new_raw)
    set_csrf_cookie(response)
    return CustomerSessionResponse(user=_to_customer_response(user))


@router.post("/logout", response_model=MessageResponse)
def logout_customer(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> MessageResponse:
    raw_refresh = request.cookies.get(CUSTOMER_REFRESH_COOKIE_NAME)
    if raw_refresh:
        now = datetime.now(timezone.utc)
        sess = db.scalar(
            select(AuthSession).where(
                AuthSession.refresh_token_hash == hash_token(raw_refresh),
                AuthSession.realm == "customer",
                AuthSession.revoked_at.is_(None),
            )
        )
        if sess:
            sess.revoked_at = now
            db.commit()

    clear_customer_session_cookie(response)
    clear_customer_refresh_cookie(response)
    return MessageResponse(message="Signed out of Customer session.")


@router.post(
    "/forgot-password",
    response_model=ForgotPasswordResponse,
    response_model_exclude_none=True,
)
def forgot_customer_password(
    payload: ForgotPasswordRequest,
    db: Session = Depends(get_db),
) -> ForgotPasswordResponse:
    normalized_email = str(payload.email).strip().lower()
    user = db.scalar(
        select(User).where(
            func.lower(User.email) == normalized_email,
            User.user_type == UserType.CUSTOMER.value,
            User.status == UserStatus.ACTIVE.value,
        )
    )

    dev_token: str | None = None
    if user:
        now = datetime.now(timezone.utc)
        raw_token = generate_opaque_token(32)
        db.add(
            AuthActionToken(
                id=f"aat-{uuid4().hex[:12]}",
                user_id=user.id,
                token_type="password_reset",
                token_hash=hash_token(raw_token),
                expires_at=now + timedelta(hours=1),
                used_at=None,
                created_at=now,
            )
        )
        db.commit()
        if settings.APP_ENV.lower() == "development":
            dev_token = raw_token

    return ForgotPasswordResponse(
        message="If an active customer account exists for that email, a password reset link has been issued.",
        devToken=dev_token,
    )


@router.post("/reset-password", response_model=MessageResponse)
def reset_customer_password(
    payload: ResetPasswordRequest,
    db: Session = Depends(get_db),
) -> MessageResponse:
    try:
        validate_password_strength(payload.new_password)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc

    now = datetime.now(timezone.utc)
    action_tok = db.scalar(
        select(AuthActionToken).where(
            AuthActionToken.token_hash == hash_token(payload.token.strip()),
            AuthActionToken.token_type == "password_reset",
        )
    )
    if (
        not action_tok
        or action_tok.used_at is not None
        or action_tok.expires_at <= now
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired password reset token.",
        )

    user = db.get(User, action_tok.user_id)
    if (
        not user
        or user.user_type != UserType.CUSTOMER.value
        or user.status != UserStatus.ACTIVE.value
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Customer account is unavailable for password reset.",
        )

    user.password_hash = hash_password(payload.new_password)
    user.failed_login_attempts = 0
    user.locked_until = None
    action_tok.used_at = now

    # Revoke all active customer refresh sessions on password reset
    db.execute(
        update(AuthSession)
        .where(
            AuthSession.user_id == user.id,
            AuthSession.realm == "customer",
            AuthSession.revoked_at.is_(None),
        )
        .values(revoked_at=now)
    )
    db.commit()
    return MessageResponse(message="Password updated and active sessions revoked.")


@router.post(
    "/request-verification",
    response_model=ForgotPasswordResponse,
    response_model_exclude_none=True,
)
def request_customer_email_verification(
    customer: User = Depends(get_current_customer),
    db: Session = Depends(get_db),
) -> ForgotPasswordResponse:
    now = datetime.now(timezone.utc)
    raw_token = generate_opaque_token(32)
    db.add(
        AuthActionToken(
            id=f"aat-{uuid4().hex[:12]}",
            user_id=customer.id,
            token_type="email_verify",
            token_hash=hash_token(raw_token),
            expires_at=now + timedelta(hours=24),
            used_at=None,
            created_at=now,
        )
    )
    db.commit()
    dev_token = raw_token if settings.APP_ENV.lower() == "development" else None
    return ForgotPasswordResponse(
        message="Email verification token issued.",
        devToken=dev_token,
    )


@router.post("/verify-email", response_model=MessageResponse)
def verify_customer_email(
    payload: VerifyEmailRequest,
    db: Session = Depends(get_db),
) -> MessageResponse:
    now = datetime.now(timezone.utc)
    action_tok = db.scalar(
        select(AuthActionToken).where(
            AuthActionToken.token_hash == hash_token(payload.token.strip()),
            AuthActionToken.token_type == "email_verify",
        )
    )
    if (
        not action_tok
        or action_tok.used_at is not None
        or action_tok.expires_at <= now
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired email verification token.",
        )

    user = db.get(User, action_tok.user_id)
    if not user or user.user_type != UserType.CUSTOMER.value:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Customer account not found.",
        )

    user.email_verified_at = now
    action_tok.used_at = now
    db.commit()
    return MessageResponse(message="Email address verified.")


@router.get("/me", response_model=CustomerSessionResponse)
def get_customer_me(
    customer: User = Depends(get_current_customer),
) -> CustomerSessionResponse:
    return CustomerSessionResponse(user=_to_customer_response(customer))


@router.patch("/profile", response_model=CustomerSessionResponse)
def update_customer_profile(
    payload: CustomerProfileUpdateRequest,
    customer: User = Depends(get_current_customer),
    db: Session = Depends(get_db),
) -> CustomerSessionResponse:
    full_name = f"{payload.first_name.strip()} {payload.last_name.strip()}".strip()
    customer.full_name = full_name
    customer.phone = payload.phone.strip() if payload.phone else None
    db.commit()
    db.refresh(customer)
    return CustomerSessionResponse(user=_to_customer_response(customer))


@router.post("/change-password", response_model=MessageResponse)
def change_customer_password(
    payload: ChangePasswordRequest,
    customer: User = Depends(get_current_customer),
    db: Session = Depends(get_db),
) -> MessageResponse:
    if not verify_password(payload.current_password, customer.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Current password is incorrect.",
        )

    try:
        validate_password_strength(payload.new_password)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc

    if payload.new_password == payload.current_password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="New password must differ from your current password.",
        )

    customer.password_hash = hash_password(payload.new_password)
    db.commit()
    return MessageResponse(message="Password updated successfully.")


@router.delete("/account", response_model=MessageResponse)
def delete_customer_account(
    response: Response,
    customer: User = Depends(get_current_customer),
    db: Session = Depends(get_db),
) -> MessageResponse:
    now = datetime.now(timezone.utc)
    customer.status = UserStatus.DELETED.value
    customer.status_reason = "Customer self-service account deletion"
    db.execute(
        update(AuthSession)
        .where(
            AuthSession.user_id == customer.id,
            AuthSession.realm == "customer",
            AuthSession.revoked_at.is_(None),
        )
        .values(revoked_at=now)
    )
    db.commit()
    clear_customer_session_cookie(response)
    clear_customer_refresh_cookie(response)
    return MessageResponse(message="Account deleted and session cleared.")
