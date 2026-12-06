from __future__ import annotations

ALLOWED_ORDER_TRANSITIONS: dict[str, list[str]] = {
    "pending": ["confirmed", "on_hold", "cancelled"],
    "confirmed": ["processing", "on_hold", "cancelled"],
    "on_hold": ["confirmed", "processing", "cancelled"],
    "processing": ["partially_shipped", "shipped", "on_hold", "cancelled"],
    "partially_shipped": ["shipped", "delivered", "on_hold"],
    "shipped": ["delivered", "completed"],
    "delivered": ["completed"],
    "completed": [],
    "cancelled": [],
}

ALLOWED_RETURN_TRANSITIONS: dict[str, list[str]] = {
    "requested": ["approved", "rejected"],
    "approved": ["label_issued"],
    "label_issued": ["in_transit"],
    "in_transit": ["received"],
    "received": ["inspected"],
    "inspected": ["refund_pending", "exchanged", "rejected"],
    "refund_pending": ["refunded"],
    "refunded": ["closed"],
    "exchanged": ["closed"],
    "rejected": ["closed"],
    "closed": [],
}


def can_customer_cancel_order(status: str) -> bool:
    return status in {"pending", "confirmed"}


def can_transition_order_status(from_status: str, to_status: str) -> bool:
    return to_status in ALLOWED_ORDER_TRANSITIONS.get(from_status, [])


def can_transition_return_status(from_status: str, to_status: str) -> bool:
    return to_status in ALLOWED_RETURN_TRANSITIONS.get(from_status, [])


def generate_tracking_number(carrier: str, seed: int) -> str:
    safe_seed = abs(int(seed)) + 101
    part_a = f"{(safe_seed * 7919) % 100000:05d}"
    part_b = f"{(safe_seed * 6971 + 4321) % 100000:05d}"

    upper = carrier.upper()
    if upper == "USPS":
        return f"940011189922{part_a}{part_b}"
    if upper == "UPS":
        return f"1Z999AA101{part_a[:3]}{part_b}"
    if upper == "FEDEX":
        return f"78{part_a}{part_b}"
    return f"{part_a}{part_b}"
