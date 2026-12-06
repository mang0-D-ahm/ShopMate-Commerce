from collections import defaultdict, deque
import math
import threading
import time
from typing import Literal

from fastapi import HTTPException, Request, status

from app.core.config import settings
from app.core.security import (
    CUSTOMER_COOKIE_NAME,
    STAFF_COOKIE_NAME,
    TokenValidationError,
    decode_customer_token,
    decode_staff_token,
)

_lock = threading.Lock()
_buckets: dict[str, deque[float]] = defaultdict(deque)


def reset_rate_limits() -> None:
    """Clear all sliding-window buckets (primarily for isolated pytest execution)."""
    with _lock:
        _buckets.clear()


def _extract_ip(request: Request) -> str:
    fwd = request.headers.get("X-Forwarded-For", "")
    if fwd:
        first = fwd.split(",")[0].strip()
        if first:
            return first
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


def _extract_actor_key(request: Request) -> str:
    cust_tok = request.cookies.get(CUSTOMER_COOKIE_NAME)
    if cust_tok:
        try:
            claims = decode_customer_token(cust_tok)
            return f"user:{claims['sub']}"
        except TokenValidationError:
            pass

    staff_tok = request.cookies.get(STAFF_COOKIE_NAME)
    if staff_tok:
        try:
            claims = decode_staff_token(staff_tok)
            return f"user:{claims['sub']}"
        except TokenValidationError:
            pass

    auth_header = request.headers.get("Authorization", "")
    if auth_header.lower().startswith("bearer "):
        raw = auth_header[7:].strip()
        if raw:
            for decoder in (decode_customer_token, decode_staff_token):
                try:
                    claims = decoder(raw)
                    return f"user:{claims['sub']}"
                except TokenValidationError:
                    continue

    return f"ip:{_extract_ip(request)}"


class RateLimiter:
    def __init__(
        self,
        *,
        bucket: str,
        max_requests: int,
        window_seconds: int = 60,
        key_mode: Literal["route_ip", "user_or_ip"] = "user_or_ip",
    ) -> None:
        self.bucket = bucket
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self.key_mode = key_mode

    def __call__(self, request: Request) -> None:
        if not settings.RATE_LIMIT_ENABLED:
            return

        if self.key_mode == "route_ip":
            subject = f"{request.url.path}:{_extract_ip(request)}"
        else:
            subject = _extract_actor_key(request)

        key = f"{self.bucket}:{subject}"
        now = time.monotonic()
        cutoff = now - self.window_seconds

        with _lock:
            q = _buckets[key]
            while q and q[0] <= cutoff:
                q.popleft()
            if len(q) >= self.max_requests:
                retry_after = max(1, math.ceil(self.window_seconds - (now - q[0])))
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="Too many requests. Please wait before retrying.",
                    headers={"Retry-After": str(retry_after)},
                )
            q.append(now)


login_rate_limit = RateLimiter(
    bucket="login", max_requests=5, window_seconds=60, key_mode="route_ip"
)
checkout_rate_limit = RateLimiter(
    bucket="checkout", max_requests=10, window_seconds=60, key_mode="user_or_ip"
)
ai_rate_limit = RateLimiter(
    bucket="ai", max_requests=20, window_seconds=60, key_mode="user_or_ip"
)
