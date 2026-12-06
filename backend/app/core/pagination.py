from __future__ import annotations

import base64
import binascii
from datetime import datetime
import json
from typing import Any

from fastapi import HTTPException, status


def encode_cursor(payload: dict[str, Any]) -> str:
    raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def decode_cursor(token: str) -> dict[str, Any]:
    trimmed = token.strip()
    if not trimmed:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Pagination cursor must not be empty.",
        )
    padding = "=" * (-len(trimmed) % 4)
    try:
        raw = base64.urlsafe_b64decode(trimmed + padding)
        parsed = json.loads(raw.decode("utf-8"))
        if not isinstance(parsed, dict):
            raise ValueError("Cursor payload must be an object.")
        return parsed
    except (binascii.Error, UnicodeDecodeError, json.JSONDecodeError, ValueError) as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid pagination cursor.",
        ) from exc


def decode_time_id_cursor(token: str) -> tuple[datetime, str]:
    data = decode_cursor(token)
    ts_raw = data.get("ts")
    rec_id = data.get("id")
    if not isinstance(ts_raw, str) or not isinstance(rec_id, str) or not rec_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid timestamp/id pagination cursor.",
        )
    try:
        dt = datetime.fromisoformat(ts_raw)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid cursor timestamp.",
        ) from exc
    return dt, rec_id
