from datetime import datetime, timezone
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.deps import get_current_customer
from app.core.security import (
    clear_customer_session_cookie,
    create_customer_token,
    hash_password,
    set_customer_session_cookie,
    validate_password_strength,
    verify_password,
)
from app.models.enums import UserStatus, UserType
from app.models.users import User
from app.schemas.auth import (
    ChangePasswordRequest,
    CustomerProfileUpdateRequest,
    CustomerRegisterRequest,
    CustomerSessionResponse,
    CustomerUserResponse,
    LoginRequest,
    MessageResponse,
)

router = APIRouter(prefix="/v1/auth/customer", tags=["Customer Auth"])


def _to_customer_response(user: User) -> CustomerUserResponse:
    return CustomerUserResponse(
        id=user.id,
        email=user.email,
        fullName=user.full_name,
        phone=user.phone,
        avatarUrl=user.avatar_url,
        userType=user.user_type,
        status=user.status,
        createdAt=user.created_at,
        lastLoginAt=user.last_login_at,
    )


@router.post(
    "/register",
    response_model=CustomerSessionResponse,
    status_code=status.HTTP_201_CREATED,
)
def register_customer(
    payload: CustomerRegisterRequest,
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
        created_at=now,
        last_login_at=now,
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    token = create_customer_token(user.id, user.email)
    set_customer_session_cookie(response, token)
    return CustomerSessionResponse(user=_to_customer_response(user))


@router.post("/login", response_model=CustomerSessionResponse)
def login_customer(
    payload: LoginRequest,
    response: Response,
    db: Session = Depends(get_db),
) -> CustomerSessionResponse:
    normalized_email = str(payload.email).strip().lower()
    user = db.scalar(select(User).where(func.lower(User.email) == normalized_email))
    if not user or not verify_password(payload.password, user.password_hash):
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

    user.last_login_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(user)

    token = create_customer_token(user.id, user.email)
    set_customer_session_cookie(response, token)
    return CustomerSessionResponse(user=_to_customer_response(user))


@router.post("/logout", response_model=MessageResponse)
def logout_customer(response: Response) -> MessageResponse:
    clear_customer_session_cookie(response)
    return MessageResponse(message="Signed out of Customer session.")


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
    customer.status = UserStatus.DELETED.value
    customer.status_reason = "Customer self-service account deletion"
    db.commit()
    clear_customer_session_cookie(response)
    return MessageResponse(message="Account deleted and session cleared.")
