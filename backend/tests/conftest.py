from __future__ import annotations

from collections.abc import Generator
from typing import Any

from fastapi.testclient import TestClient
import pytest

from app.ai.chattermate_client import reset_circuit_breaker
from app.ai.gateway import reset_guest_ai_counters
from app.core.rate_limit import reset_rate_limits
from app.main import app


class CsrfTestClient(TestClient):
    """TestClient that automatically forwards double-submit csrf_token cookies."""

    def request(self, method: str, url: str, **kwargs: Any):  # type: ignore[override]
        if method.upper() in {"POST", "PUT", "PATCH", "DELETE"}:
            headers = dict(kwargs.pop("headers", None) or {})
            has_csrf_header = any(k.lower() == "x-csrf-token" for k in headers)
            csrf_cookie = self.cookies.get("csrf_token")
            if not has_csrf_header and csrf_cookie:
                headers["X-CSRF-Token"] = csrf_cookie
            kwargs["headers"] = headers
        return super().request(method, url, **kwargs)


@pytest.fixture(autouse=True)
def _isolate_rate_limits() -> Generator[None, None, None]:
    reset_rate_limits()
    reset_guest_ai_counters()
    reset_circuit_breaker()
    yield
    reset_rate_limits()
    reset_guest_ai_counters()
    reset_circuit_breaker()


@pytest.fixture
def client() -> Generator[CsrfTestClient, None, None]:
    with CsrfTestClient(app) as c:
        yield c
