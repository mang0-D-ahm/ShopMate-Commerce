from __future__ import annotations

from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

from sqlalchemy.orm import Session

from app.models.system import AuditLog
from app.models.users import User


def log_audit_event(
    db: Session,
    *,
    actor: User | None = None,
    actor_id: str | None = None,
    actor_name: str | None = None,
    actor_role: str | None = None,
    action: str,
    resource_type: str,
    resource_id: str,
    summary: str,
    metadata: dict[str, Any] | None = None,
) -> AuditLog:
    resolved_id = actor_id or (actor.id if actor else "system")
    resolved_name = actor_name or (actor.full_name if actor else "System")
    raw_role = actor_role or (
        actor.staff_role if actor and actor.staff_role else "system"
    )
    resolved_role = str(getattr(raw_role, "value", raw_role))

    entry = AuditLog(
        id=f"aud-{uuid4().hex[:12]}",
        actor_id=resolved_id,
        actor_name=resolved_name,
        actor_role=resolved_role,
        action=action,
        entity_type=resource_type,
        entity_id=resource_id,
        summary=summary,
        metadata_json=metadata,
        created_at=datetime.now(timezone.utc),
    )
    db.add(entry)
    return entry
