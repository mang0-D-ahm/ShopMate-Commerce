from enum import Enum


class UserType(str, Enum):
    CUSTOMER = "customer"
    STAFF = "staff"


class UserStatus(str, Enum):
    ACTIVE = "active"
    INVITED = "invited"
    SUSPENDED = "suspended"
    LOCKED = "locked"
    DELETED = "deleted"


class StaffRole(str, Enum):
    SUPER_ADMIN = "super_admin"
    STORE_MANAGER = "store_manager"
    CATALOG = "catalog"
    INVENTORY = "inventory"
    FULFILLMENT = "fulfillment"
    SUPPORT = "support"
    ANALYST = "analyst"


class ProductStatus(str, Enum):
    DRAFT = "draft"
    ACTIVE = "active"
    ARCHIVED = "archived"


class InventoryMovementType(str, Enum):
    RESTOCK = "restock"
    RESERVE = "reserve"
    RELEASE = "release"
    COMMIT = "commit"
    ADJUST = "adjust"
    TRANSFER_IN = "transfer_in"
    TRANSFER_OUT = "transfer_out"
    RETURN_RESTOCK = "return_restock"


class CarrierCode(str, Enum):
    USPS = "USPS"
    UPS = "UPS"
    FEDEX = "FedEx"
    DHL = "DHL"


class OrderStatus(str, Enum):
    PENDING = "pending"
    CONFIRMED = "confirmed"
    PROCESSING = "processing"
    PARTIALLY_SHIPPED = "partially_shipped"
    SHIPPED = "shipped"
    DELIVERED = "delivered"
    COMPLETED = "completed"
    CANCELLED = "cancelled"
    ON_HOLD = "on_hold"


class PaymentStatus(str, Enum):
    UNPAID = "unpaid"
    PENDING = "pending"
    AUTHORIZED = "authorized"
    PAID = "paid"
    FAILED = "failed"
    PARTIALLY_REFUNDED = "partially_refunded"
    REFUNDED = "refunded"
    VOIDED = "voided"


class FulfillmentStatus(str, Enum):
    UNFULFILLED = "unfulfilled"
    PARTIALLY_FULFILLED = "partially_fulfilled"
    FULFILLED = "fulfilled"
    RETURNED = "returned"
    PARTIALLY_RETURNED = "partially_returned"


class ShipmentStatus(str, Enum):
    LABEL_CREATED = "label_created"
    PICKED_UP = "picked_up"
    IN_TRANSIT = "in_transit"
    OUT_FOR_DELIVERY = "out_for_delivery"
    DELIVERED = "delivered"
    DELAYED = "delayed"
    EXCEPTION = "exception"
    RETURNED_TO_SENDER = "returned_to_sender"


class ReturnStatus(str, Enum):
    REQUESTED = "requested"
    APPROVED = "approved"
    REJECTED = "rejected"
    LABEL_ISSUED = "label_issued"
    IN_TRANSIT = "in_transit"
    RECEIVED = "received"
    INSPECTED = "inspected"
    REFUND_PENDING = "refund_pending"
    REFUNDED = "refunded"
    EXCHANGED = "exchanged"
    CLOSED = "closed"


class RefundStatus(str, Enum):
    PENDING = "pending"
    PROCESSED = "processed"
    FAILED = "failed"
    CANCELLED = "cancelled"


class TicketStatus(str, Enum):
    OPEN = "open"
    PENDING_CUSTOMER = "pending_customer"
    PENDING_INTERNAL = "pending_internal"
    ESCALATED = "escalated"
    RESOLVED = "resolved"
    CLOSED = "closed"


class TicketCategory(str, Enum):
    ORDER = "order"
    SHIPPING = "shipping"
    RETURN = "return"
    PRODUCT = "product"
    BILLING = "billing"
    ACCOUNT = "account"


class TicketPriority(str, Enum):
    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"
    URGENT = "urgent"


class TicketSenderType(str, Enum):
    CUSTOMER = "customer"
    STAFF = "staff"
    AI_ASSISTANT = "ai_assistant"


class ReviewStatus(str, Enum):
    PENDING = "pending"
    APPROVED = "approved"
    REJECTED = "rejected"
    FLAGGED = "flagged"


class BannerPlacement(str, Enum):
    HERO = "hero"
    PROMO_STRIP = "promo_strip"
    CATEGORY_FEATURE = "category_feature"


class AiIntent(str, Enum):
    PRODUCT_SEARCH = "product_search"
    ORDER_STATUS = "order_status"
    POLICY_FAQ = "policy_faq"
    RETURN_HELP = "return_help"
    HANDOFF = "handoff"
    GUARDRAIL_BLOCKED = "guardrail_blocked"


class AiLogStatus(str, Enum):
    SUCCESS = "success"
    BLOCKED_GUARDRAIL = "blocked_guardrail"
    RATE_LIMITED = "rate_limited"
    ERROR = "error"
