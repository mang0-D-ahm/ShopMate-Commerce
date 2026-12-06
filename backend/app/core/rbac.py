from copy import deepcopy
import re
from typing import Any

ROLE_PERMISSIONS: dict[str, list[str]] = {
    "super_admin": [
        "dashboard",
        "orders",
        "fulfillment",
        "returns",
        "catalog",
        "inventory",
        "customers",
        "support",
        "reviews",
        "cms",
        "analytics",
        "ai_usage",
        "ai_prompts",
        "staff",
        "audit_logs",
        "settings",
    ],
    "store_manager": [
        "dashboard",
        "orders",
        "fulfillment",
        "returns",
        "catalog",
        "inventory",
        "customers",
        "support",
        "reviews",
        "cms",
        "analytics",
        "ai_usage",
        "audit_logs",
    ],
    "catalog": ["dashboard", "catalog", "reviews", "cms"],
    "inventory": ["dashboard", "inventory", "catalog", "fulfillment", "analytics"],
    "fulfillment": ["dashboard", "orders", "fulfillment", "returns", "inventory"],
    "support": ["dashboard", "orders", "returns", "customers", "support", "reviews"],
    "analyst": [
        "dashboard",
        "orders",
        "inventory",
        "customers",
        "analytics",
        "ai_usage",
        "audit_logs",
    ],
}

READ_ONLY_ROLES = {"analyst"}

_EMAIL_KEYS = {"email", "customerEmail", "customer_email"}
_PHONE_KEYS = {"phone", "customerPhone", "customer_phone"}
_ADDRESS_LINE_KEYS = {
    "line1",
    "line2",
    "street",
    "addressLine1",
    "addressLine2",
    "address_line1",
    "address_line2",
}


def get_permissions_for_role(role: str | None) -> list[str]:
    if not role:
        return []
    return list(ROLE_PERMISSIONS.get(role, []))


def has_permission(role: str | None, domain: str, action: str = "read") -> bool:
    if not role or role not in ROLE_PERMISSIONS:
        return False
    if action != "read" and role in READ_ONLY_ROLES:
        return False
    return domain in ROLE_PERMISSIONS[role]


def mask_email(email: str) -> str:
    trimmed = email.strip()
    at_idx = trimmed.find("@")
    if at_idx <= 0:
        return "***"
    return f"{trimmed[0]}***@{trimmed[at_idx + 1:]}"


def mask_phone(phone: str | None) -> str:
    if not phone:
        return "—"
    digits = re.sub(r"\D", "", phone)
    if len(digits) < 4:
        return "(***) ***-****"
    return f"(***) ***-{digits[-4:]}"


def mask_address_line(line: str | None) -> str | None:
    if line is None:
        return None
    if not line.strip():
        return ""
    return "[REDACTED STREET]"


def _mask_value(val: Any) -> Any:
    if isinstance(val, list):
        return [_mask_value(item) for item in val]
    if isinstance(val, dict):
        masked: dict[str, Any] = {}
        for k, v in val.items():
            if k in _EMAIL_KEYS and isinstance(v, str):
                masked[k] = mask_email(v)
            elif k in _PHONE_KEYS and (isinstance(v, str) or v is None):
                masked[k] = mask_phone(v)
            elif k in _ADDRESS_LINE_KEYS and (isinstance(v, str) or v is None):
                masked[k] = mask_address_line(v)
            else:
                masked[k] = _mask_value(v)
        return masked
    return val


def mask_pii_for_role(role: str | None, payload: Any) -> Any:
    if role != "analyst":
        return payload
    return _mask_value(deepcopy(payload))
