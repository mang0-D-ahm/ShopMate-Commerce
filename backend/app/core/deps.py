from collections.abc import Callable

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.rbac import has_permission
from app.core.security import (
    CUSTOMER_COOKIE_NAME,
    STAFF_COOKIE_NAME,
    TokenValidationError,
    decode_customer_token,
    decode_staff_token,
)
from app.models.users import User


def _extract_token(request: Request, cookie_name: str) -> str | None:
    cookie_token = request.cookies.get(cookie_name)
    if cookie_token:
        return cookie_token
    auth_header = request.headers.get("Authorization", "")
    if auth_header.lower().startswith("bearer "):
        return auth_header[7:].strip() or None
    return None


def get_current_customer(
    request: Request,
    db: Session = Depends(get_db),
) -> User:
    token = _extract_token(request, CUSTOMER_COOKIE_NAME)
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Customer authentication required.",
        )

    try:
        payload = decode_customer_token(token)
    except TokenValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=str(exc),
        ) from exc

    user = db.get(User, payload["sub"])
    if not user or user.user_type != "customer":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Customer account not found for token.",
        )
    if user.status != "active":
        status_val = getattr(user.status, "value", user.status)
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Customer account is {status_val}.",
        )
    return user


def get_optional_customer(
    request: Request,
    db: Session = Depends(get_db),
) -> User | None:
    token = _extract_token(request, CUSTOMER_COOKIE_NAME)
    if not token:
        return None
    try:
        payload = decode_customer_token(token)
    except TokenValidationError:
        return None

    user = db.get(User, payload["sub"])
    if not user or user.user_type != "customer" or user.status != "active":
        return None
    return user


def get_current_staff(
    request: Request,
    db: Session = Depends(get_db),
) -> User:
    token = _extract_token(request, STAFF_COOKIE_NAME)
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Staff authentication required.",
        )

    try:
        payload = decode_staff_token(token)
    except TokenValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=str(exc),
        ) from exc

    user = db.get(User, payload["sub"])
    if not user or user.user_type != "staff":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Staff account not found for token.",
        )
    if user.status != "active":
        status_val = getattr(user.status, "value", user.status)
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Staff account is {status_val}.",
        )
    return user


def require_staff_roles(*allowed_roles: str) -> Callable[..., User]:
    def _guard(staff: User = Depends(get_current_staff)) -> User:
        if staff.staff_role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={
                    "code": "FORBIDDEN_ROLE",
                    "message": "Your staff role is not permitted to perform this action.",
                    "role": staff.staff_role,
                    "requiredRoles": list(allowed_roles),
                },
            )
        return staff

    return _guard


def require_permission(domain: str, action: str = "read") -> Callable[..., User]:
    def _guard(staff: User = Depends(get_current_staff)) -> User:
        if not has_permission(staff.staff_role, domain, action):
            role_val = getattr(staff.staff_role, "value", staff.staff_role)
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={
                    "code": "FORBIDDEN_PERMISSION",
                    "message": f"Role '{role_val}' lacks '{action}' permission on '{domain}'.",
                    "role": role_val,
                    "domain": domain,
                    "action": action,
                },
            )
        return staff

    return _guard
