from __future__ import annotations

import threading
import time
from typing import Any

import httpx

from app.core.config import settings

CIRCUIT_BREAKER_MESSAGE = "Assistant unavailable — browse or contact support."


class ChatterMateUnavailableError(Exception):
    """Raised when live ChatterMate upstream fails or circuit breaker is open."""


class _CircuitBreaker:
    def __init__(self, failure_threshold: int = 3, cooldown_seconds: float = 60.0) -> None:
        self.failure_threshold = failure_threshold
        self.cooldown_seconds = cooldown_seconds
        self._lock = threading.Lock()
        self._consecutive_failures = 0
        self._open_until = 0.0

    def ensure_closed(self) -> None:
        now = time.monotonic()
        with self._lock:
            if self._open_until > now:
                raise ChatterMateUnavailableError(CIRCUIT_BREAKER_MESSAGE)
            if self._open_until and self._open_until <= now:
                # Half-open transition: allow next probe attempt
                self._open_until = 0.0

    def record_success(self) -> None:
        with self._lock:
            self._consecutive_failures = 0
            self._open_until = 0.0

    def record_failure(self) -> None:
        now = time.monotonic()
        with self._lock:
            self._consecutive_failures += 1
            if self._consecutive_failures >= self.failure_threshold:
                self._open_until = now + self.cooldown_seconds

    def reset(self) -> None:
        with self._lock:
            self._consecutive_failures = 0
            self._open_until = 0.0

    def snapshot(self) -> dict[str, Any]:
        now = time.monotonic()
        with self._lock:
            is_open = self._open_until > now
            return {
                "isOpen": is_open,
                "consecutiveFailures": self._consecutive_failures,
                "cooldownRemainingSeconds": max(0, int(self._open_until - now))
                if is_open
                else 0,
            }


_circuit_breaker = _CircuitBreaker(failure_threshold=3, cooldown_seconds=60.0)


def reset_circuit_breaker() -> None:
    _circuit_breaker.reset()


def get_circuit_breaker_status() -> dict[str, Any]:
    return _circuit_breaker.snapshot()


def is_mock_mode() -> bool:
    key = settings.CHATTERMATE_API_KEY.strip().lower()
    base = settings.CHATTERMATE_BASE_URL.strip()
    return not base or key in {"", "mock", "test"}


class ChatterMateClient:
    """Single isolated adapter for ChatterMate.ai chat completions."""

    @staticmethod
    def _post_live_json(
        url: str, body: dict[str, Any], headers: dict[str, str]
    ) -> httpx.Response:
        with httpx.Client(timeout=settings.CHATTERMATE_TIMEOUT_S) as client:
            return client.post(url, json=body, headers=headers)

    def complete(
        self,
        *,
        messages: list[dict[str, str]],
        grounded_reply: str,
        system_prompt: str = "",
        temperature: float = 0.2,
        max_tokens: int = 700,
    ) -> dict[str, Any]:
        if is_mock_mode():
            joined_user = " ".join(
                m.get("content", "") for m in messages if m.get("role") == "user"
            )
            req_tokens = max(
                120,
                280
                + int(len(system_prompt) * 0.25)
                + int(len(joined_user) * 1.4),
            )
            resp_tokens = max(40, int(len(grounded_reply) * 0.85) + 32)
            latency_ms = 140 + ((len(joined_user) * 7 + len(grounded_reply)) % 120)
            return {
                "text": grounded_reply,
                "request_tokens": req_tokens,
                "response_tokens": resp_tokens,
                "latency_ms": latency_ms,
                "mode": "mock",
            }

        _circuit_breaker.ensure_closed()

        url = (
            f"{settings.CHATTERMATE_BASE_URL.rstrip('/')}/"
            f"{settings.CHATTERMATE_CHAT_PATH.lstrip('/')}"
        )
        headers: dict[str, str] = {"Content-Type": "application/json"}
        api_key = settings.CHATTERMATE_API_KEY.strip()
        if api_key:
            headers[settings.CHATTERMATE_AUTH_HEADER] = (
                f"{settings.CHATTERMATE_AUTH_PREFIX}{api_key}"
            )

        upstream_messages: list[dict[str, str]] = []
        if system_prompt:
            upstream_messages.append({"role": "system", "content": system_prompt})
        upstream_messages.extend(messages)

        body = {
            "model": settings.CHATTERMATE_MODEL,
            "messages": upstream_messages,
            "temperature": temperature,
            "max_tokens": max_tokens,
        }

        started = time.perf_counter()
        try:
            resp = self._post_live_json(url, body, headers)
        except (httpx.TimeoutException, httpx.RequestError) as exc:
            _circuit_breaker.record_failure()
            raise ChatterMateUnavailableError(CIRCUIT_BREAKER_MESSAGE) from exc

        if resp.status_code >= 500:
            _circuit_breaker.record_failure()
            raise ChatterMateUnavailableError(CIRCUIT_BREAKER_MESSAGE)

        if resp.status_code >= 400:
            raise ChatterMateUnavailableError(CIRCUIT_BREAKER_MESSAGE)

        _circuit_breaker.record_success()
        latency_ms = max(1, int((time.perf_counter() - started) * 1000))

        try:
            data = resp.json()
        except ValueError as exc:
            raise ChatterMateUnavailableError(CIRCUIT_BREAKER_MESSAGE) from exc

        text = ""
        if isinstance(data, dict):
            choices = data.get("choices")
            if isinstance(choices, list) and choices:
                first = choices[0] or {}
                if isinstance(first, dict):
                    msg = first.get("message") or {}
                    if isinstance(msg, dict) and isinstance(msg.get("content"), str):
                        text = msg["content"].strip()
                    elif isinstance(first.get("text"), str):
                        text = first["text"].strip()
            if not text:
                for key_name in ("text", "reply", "content", "output"):
                    if isinstance(data.get(key_name), str) and data[key_name].strip():
                        text = data[key_name].strip()
                        break

        if not text:
            text = grounded_reply

        usage = data.get("usage") if isinstance(data, dict) else None
        req_tokens = (
            int(usage.get("prompt_tokens", 0))
            if isinstance(usage, dict) and usage.get("prompt_tokens") is not None
            else max(100, int(sum(len(m.get("content", "")) for m in upstream_messages) * 0.4))
        )
        resp_tokens = (
            int(usage.get("completion_tokens", 0))
            if isinstance(usage, dict) and usage.get("completion_tokens") is not None
            else max(30, int(len(text) * 0.4))
        )

        return {
            "text": text,
            "request_tokens": req_tokens,
            "response_tokens": resp_tokens,
            "latency_ms": latency_ms,
            "mode": "live",
        }


chattermate_client = ChatterMateClient()
