import base64
from datetime import datetime, timedelta, timezone
import hashlib
import re
import secrets
from typing import Any

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError
from cryptography.fernet import Fernet, InvalidToken
from fastapi import Response
import jwt
from jwt import InvalidTokenError
import pyotp

from app.core.config import settings

CUSTOMER_COOKIE_NAME = "shopmate_customer_session"
STAFF_COOKIE_NAME = "shopmate_staff_session"
CUSTOMER_REFRESH_COOKIE_NAME = "shopmate_customer_refresh"
STAFF_REFRESH_COOKIE_NAME = "shopmate_staff_refresh"
CSRF_COOKIE_NAME = "csrf_token"
MFA_ENC_PREFIX = "enc:"
MIN_PASSWORD_LENGTH = 12

_ph = PasswordHasher()


class TokenValidationError(Exception):
    """Raised when a JWT fails signature verification, expiry, or realm checks."""


def validate_password_strength(plain: str) -> None:
    if len(plain) < MIN_PASSWORD_LENGTH:
        raise ValueError(
            f"Password must be at least {MIN_PASSWORD_LENGTH} characters long."
        )


def hash_password(plain: str) -> str:
    return _ph.hash(plain)


def verify_password(plain: str, hashed: str) -> bool:
    if not plain or not hashed:
        return False
    try:
        return _ph.verify(hashed, plain)
    except (VerifyMismatchError, InvalidHashError, VerificationError):
        return False


def generate_opaque_token(nbytes: int = 48) -> str:
    return secrets.token_urlsafe(nbytes)


def hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def create_customer_token(user_id: str, email: str) -> str:
    now = datetime.now(timezone.utc)
    exp = now + timedelta(minutes=settings.ACCESS_TOKEN_TTL_MINUTES)
    payload = {
        "sub": user_id,
        "email": email,
        "realm": "customer",
        "iat": int(now.timestamp()),
        "exp": int(exp.timestamp()),
    }
    return jwt.encode(
        payload, settings.JWT_CUSTOMER_SECRET, algorithm=settings.JWT_ALGORITHM
    )


def create_mfa_challenge_token(user_id: str, email: str) -> str:
    now = datetime.now(timezone.utc)
    exp = now + timedelta(minutes=settings.MFA_CHALLENGE_TTL_MINUTES)
    payload = {
        "sub": user_id,
        "email": email,
        "realm": "staff_mfa_challenge",
        "iat": int(now.timestamp()),
        "exp": int(exp.timestamp()),
    }
    return jwt.encode(
        payload, settings.JWT_STAFF_SECRET, algorithm=settings.JWT_ALGORITHM
    )


def create_staff_token(user_id: str, email: str, staff_role: str) -> str:
    now = datetime.now(timezone.utc)
    exp = now + timedelta(minutes=settings.ACCESS_TOKEN_TTL_MINUTES)
    payload = {
        "sub": user_id,
        "email": email,
        "realm": "staff",
        "role": staff_role,
        "mfa_verified": True,
        "iat": int(now.timestamp()),
        "exp": int(exp.timestamp()),
    }
    return jwt.encode(
        payload, settings.JWT_STAFF_SECRET, algorithm=settings.JWT_ALGORITHM
    )


def decode_customer_token(token: str) -> dict[str, Any]:
    try:
        payload = jwt.decode(
            token,
            settings.JWT_CUSTOMER_SECRET,
            algorithms=[settings.JWT_ALGORITHM],
        )
    except InvalidTokenError as exc:
        raise TokenValidationError("Invalid or expired customer session token.") from exc

    if payload.get("realm") != "customer" or not isinstance(payload.get("sub"), str):
        raise TokenValidationError("Invalid customer token realm.")
    return payload


def decode_mfa_challenge_token(token: str) -> dict[str, Any]:
    try:
        payload = jwt.decode(
            token,
            settings.JWT_STAFF_SECRET,
            algorithms=[settings.JWT_ALGORITHM],
        )
    except InvalidTokenError as exc:
        raise TokenValidationError("Invalid or expired MFA challenge token.") from exc

    if payload.get("realm") != "staff_mfa_challenge" or not isinstance(
        payload.get("sub"), str
    ):
        raise TokenValidationError("Invalid MFA challenge token realm.")
    return payload


def decode_staff_token(token: str) -> dict[str, Any]:
    try:
        payload = jwt.decode(
            token,
            settings.JWT_STAFF_SECRET,
            algorithms=[settings.JWT_ALGORITHM],
        )
    except InvalidTokenError as exc:
        raise TokenValidationError("Invalid or expired staff session token.") from exc

    if (
        payload.get("realm") != "staff"
        or payload.get("mfa_verified") is not True
        or not isinstance(payload.get("sub"), str)
    ):
        raise TokenValidationError("Staff session requires completed MFA.")
    return payload


def set_customer_session_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        key=CUSTOMER_COOKIE_NAME,
        value=token,
        httponly=True,
        samesite="lax",
        secure=(settings.APP_ENV.lower() == "production"),
        path="/",
        max_age=settings.ACCESS_TOKEN_TTL_MINUTES * 60,
    )


def clear_customer_session_cookie(response: Response) -> None:
    response.delete_cookie(
        key=CUSTOMER_COOKIE_NAME,
        httponly=True,
        samesite="lax",
        secure=(settings.APP_ENV.lower() == "production"),
        path="/",
    )


def set_customer_refresh_cookie(response: Response, raw_refresh: str) -> None:
    response.set_cookie(
        key=CUSTOMER_REFRESH_COOKIE_NAME,
        value=raw_refresh,
        httponly=True,
        samesite="lax",
        secure=(settings.APP_ENV.lower() == "production"),
        path="/",
        max_age=settings.CUSTOMER_REFRESH_TTL_DAYS * 86400,
    )


def clear_customer_refresh_cookie(response: Response) -> None:
    response.delete_cookie(
        key=CUSTOMER_REFRESH_COOKIE_NAME,
        httponly=True,
        samesite="lax",
        secure=(settings.APP_ENV.lower() == "production"),
        path="/",
    )


def set_staff_session_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        key=STAFF_COOKIE_NAME,
        value=token,
        httponly=True,
        samesite="lax",
        secure=(settings.APP_ENV.lower() == "production"),
        path="/",
        max_age=settings.ACCESS_TOKEN_TTL_MINUTES * 60,
    )


def clear_staff_session_cookie(response: Response) -> None:
    response.delete_cookie(
        key=STAFF_COOKIE_NAME,
        httponly=True,
        samesite="lax",
        secure=(settings.APP_ENV.lower() == "production"),
        path="/",
    )


def set_staff_refresh_cookie(response: Response, raw_refresh: str) -> None:
    response.set_cookie(
        key=STAFF_REFRESH_COOKIE_NAME,
        value=raw_refresh,
        httponly=True,
        samesite="lax",
        secure=(settings.APP_ENV.lower() == "production"),
        path="/",
        max_age=settings.STAFF_REFRESH_TTL_HOURS * 3600,
    )


def clear_staff_refresh_cookie(response: Response) -> None:
    response.delete_cookie(
        key=STAFF_REFRESH_COOKIE_NAME,
        httponly=True,
        samesite="lax",
        secure=(settings.APP_ENV.lower() == "production"),
        path="/",
    )


def set_csrf_cookie(response: Response, token: str | None = None) -> str:
    csrf_val = token or secrets.token_urlsafe(32)
    response.set_cookie(
        key=CSRF_COOKIE_NAME,
        value=csrf_val,
        httponly=False,
        samesite="lax",
        secure=(settings.APP_ENV.lower() == "production"),
        path="/",
        max_age=settings.CUSTOMER_REFRESH_TTL_DAYS * 86400,
    )
    return csrf_val


def _get_mfa_fernet() -> Fernet:
    configured = settings.MFA_ENCRYPTION_KEY.strip()
    if configured:
        return Fernet(configured.encode("utf-8"))
    if settings.APP_ENV.lower() == "production":
        raise RuntimeError("MFA_ENCRYPTION_KEY must be configured in production.")
    digest = hashlib.sha256(settings.JWT_STAFF_SECRET.encode("utf-8")).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def encrypt_mfa_secret(secret: str) -> str:
    trimmed = secret.strip()
    if trimmed.startswith(MFA_ENC_PREFIX):
        # Validate already-encrypted token
        decrypt_mfa_secret(trimmed)
        return trimmed
    encrypted = _get_mfa_fernet().encrypt(trimmed.encode("utf-8")).decode("utf-8")
    return f"{MFA_ENC_PREFIX}{encrypted}"


def decrypt_mfa_secret(stored_secret: str | None) -> str | None:
    if not stored_secret:
        return None
    trimmed = stored_secret.strip()
    if not trimmed.startswith(MFA_ENC_PREFIX):
        return trimmed
    raw_token = trimmed[len(MFA_ENC_PREFIX) :].encode("utf-8")
    try:
        return _get_mfa_fernet().decrypt(raw_token).decode("utf-8")
    except InvalidToken as exc:
        raise ValueError("Unable to decrypt stored MFA secret.") from exc


def generate_mfa_secret() -> str:
    return pyotp.random_base32()


def build_totp_uri(
    email: str, secret: str, issuer: str = "ShopMate Commerce Admin"
) -> str:
    plain_secret = decrypt_mfa_secret(secret) or secret
    return pyotp.TOTP(plain_secret).provisioning_uri(name=email, issuer_name=issuer)


def verify_totp_code(secret: str | None, code: str) -> bool:
    normalized = code.strip()
    if not re.fullmatch(r"\d{6}", normalized):
        return False
    plain_secret = decrypt_mfa_secret(secret)
    if plain_secret and pyotp.TOTP(plain_secret).verify(normalized, valid_window=1):
        return True
    if settings.dev_mfa_bypass_enabled:
        return True
    return False
