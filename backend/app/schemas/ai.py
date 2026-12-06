from __future__ import annotations

from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import Field

from app.schemas.auth import CamelModel


class AiToolExecutionOut(CamelModel):
    tool: str
    summary: str


class AiProductCardOut(CamelModel):
    product_id: str = Field(..., alias="productId")
    variant_id: str = Field(..., alias="variantId")
    slug: str
    sku: str
    name: str
    variant_title: str = Field(..., alias="variantTitle")
    price_cents: int = Field(..., alias="priceCents")
    compare_at_cents: int | None = Field(default=None, alias="compareAtCents")
    available_stock: int = Field(..., alias="availableStock")
    image_url: str = Field(..., alias="imageUrl")
    rating_avg: float = Field(..., alias="ratingAvg")
    rating_count: int = Field(..., alias="ratingCount")


class AiOrderSnapshotOut(CamelModel):
    order_number: str = Field(..., alias="orderNumber")
    status: str
    payment_status: str = Field(..., alias="paymentStatus")
    fulfillment_status: str = Field(..., alias="fulfillmentStatus")
    total_cents: int = Field(..., alias="totalCents")
    created_at: datetime = Field(..., alias="createdAt")
    latest_shipment: dict[str, Any] | None = Field(
        default=None, alias="latestShipment"
    )


class AiPolicyLinkOut(CamelModel):
    label: str
    href: str


class AiProposedActionOut(CamelModel):
    type: Literal["cancel_order", "start_return", "escalate_ticket"]
    label: str
    target_id: str = Field(..., alias="targetId")
    payload: dict[str, Any] = Field(default_factory=dict)


class AiChatHistoryTurnIn(CamelModel):
    role: Literal["user", "assistant"]
    text: str = Field(..., min_length=1, max_length=4000)


class AiChatIn(CamelModel):
    message: str = Field(..., min_length=1, max_length=4000)
    conversation_id: UUID | None = Field(default=None, alias="conversationId")
    history: list[AiChatHistoryTurnIn] = Field(default_factory=list)


class AiChatResponseOut(CamelModel):
    conversation_id: UUID = Field(..., alias="conversationId")
    message_id: UUID = Field(..., alias="messageId")
    reply_text: str = Field(..., alias="replyText")
    intent: str
    tools_used: list[AiToolExecutionOut] = Field(
        default_factory=list, alias="toolsUsed"
    )
    recommended_products: list[AiProductCardOut] = Field(
        default_factory=list, alias="recommendedProducts"
    )
    order_snapshot: AiOrderSnapshotOut | None = Field(
        default=None, alias="orderSnapshot"
    )
    policy_links: list[AiPolicyLinkOut] = Field(
        default_factory=list, alias="policyLinks"
    )
    proposed_actions: list[AiProposedActionOut] = Field(
        default_factory=list, alias="proposedActions"
    )
    suggest_handoff: bool = Field(default=False, alias="suggestHandoff")
    status: str
    mode: Literal["mock", "live"] = "mock"
    prompt_tokens: int = Field(0, alias="promptTokens")
    completion_tokens: int = Field(0, alias="completionTokens")
    latency_ms: int = Field(0, alias="latencyMs")
    estimated_cost_cents: int = Field(0, alias="estimatedCostCents")


class AiStatusOut(CamelModel):
    assistant_enabled: bool = Field(..., alias="assistantEnabled")
    allow_human_handoff: bool = Field(..., alias="allowHumanHandoff")
    allow_order_lookup: bool = Field(..., alias="allowOrderLookup")
    mode: Literal["mock", "live"]
    model_name: str = Field(..., alias="modelName")
    daily_token_budget: int = Field(..., alias="dailyTokenBudget")
    max_tool_calls_per_turn: int = Field(..., alias="maxToolCallsPerTurn")
    pii_redaction_enabled: bool = Field(..., alias="piiRedactionEnabled")


class AiHandoffIn(CamelModel):
    conversation_id: UUID | None = Field(default=None, alias="conversationId")
    subject: str = Field(..., min_length=3, max_length=240)
    category: Literal[
        "order", "shipping", "return", "product", "billing", "account"
    ] = "order"
    customer_name: str | None = Field(default=None, alias="customerName", max_length=160)
    customer_email: str | None = Field(default=None, alias="customerEmail", max_length=255)
    order_number: str | None = Field(default=None, alias="orderNumber", max_length=40)
    note: str = Field(default="", max_length=2000)
    transcript: str = Field(default="", max_length=8000)


class AiHandoffOut(CamelModel):
    ok: bool = True
    ticket_id: str = Field(..., alias="ticketId")
    ticket_number: str = Field(..., alias="ticketNumber")
    status: str


class AiFeedbackIn(CamelModel):
    conversation_id: UUID = Field(..., alias="conversationId")
    message_id: UUID = Field(..., alias="messageId")
    rating: Literal["up", "down"]
    comment: str | None = Field(default=None, max_length=1000)


class AiFeedbackOut(CamelModel):
    ok: bool = True
    id: UUID
    rating: Literal["up", "down"]


class AiPersistedMessageOut(CamelModel):
    id: UUID
    role: Literal["user", "assistant"]
    content: str
    metadata: dict[str, Any] = Field(default_factory=dict)
    created_at: datetime = Field(..., alias="createdAt")


class AiConversationOut(CamelModel):
    id: UUID
    surface: Literal["storefront", "account", "admin"]
    title: str
    messages: list[AiPersistedMessageOut]
    created_at: datetime = Field(..., alias="createdAt")
    updated_at: datetime = Field(..., alias="updatedAt")


# ---------------------------------------------------------------------------
# Admin Copilot Tools & Governance
# ---------------------------------------------------------------------------


class GenerateProductCopyIn(CamelModel):
    product_id: str | None = Field(default=None, alias="productId")
    name: str | None = Field(default=None, max_length=240)
    category: str | None = Field(default=None, max_length=140)
    specs: dict[str, str] = Field(default_factory=dict)
    tone: Literal["editorial", "technical", "concise"] = "editorial"


class GenerateProductCopyOut(CamelModel):
    title: str
    short_desc: str = Field(..., alias="shortDesc")
    description: str
    seo_title: str = Field(..., alias="seoTitle")
    seo_description: str = Field(..., alias="seoDescription")
    tags: list[str]
    mode: Literal["mock", "live"] = "mock"


class SummarizeReviewsIn(CamelModel):
    product_id: str = Field(..., alias="productId", min_length=1)


class SummarizeReviewsOut(CamelModel):
    product_id: str = Field(..., alias="productId")
    product_name: str = Field(..., alias="productName")
    approved_review_count: int = Field(..., alias="approvedReviewCount")
    average_rating: float = Field(..., alias="averageRating")
    summary: str
    highlights: list[str]
    concerns: list[str]
    mode: Literal["mock", "live"] = "mock"


class TriageReturnOut(CamelModel):
    rma_number: str = Field(..., alias="rmaNumber")
    order_number: str = Field(..., alias="orderNumber")
    current_status: str = Field(..., alias="currentStatus")
    eligible_within_window: bool = Field(..., alias="eligibleWithinWindow")
    recommended_outcome: Literal[
        "approve_refund", "approve_exchange", "request_inspection", "reject_out_of_window"
    ] = Field(..., alias="recommendedOutcome")
    rationale: str
    suggested_note: str = Field(..., alias="suggestedNote")
    mode: Literal["mock", "live"] = "mock"


class AiPromptVersionOut(CamelModel):
    version: str
    system_prompt: str = Field(..., alias="systemPrompt")
    temperature: float
    max_tokens: int = Field(..., alias="maxTokens")
    updated_at: datetime | str = Field(..., alias="updatedAt")
    updated_by: str = Field(..., alias="updatedBy")
    note: str | None = None


class AiPromptOut(CamelModel):
    id: str
    name: str
    description: str
    version: str
    system_prompt: str = Field(..., alias="systemPrompt")
    temperature: float
    max_tokens: int = Field(..., alias="maxTokens")
    updated_by: str = Field(..., alias="updatedBy")
    updated_at: datetime = Field(..., alias="updatedAt")
    history: list[AiPromptVersionOut] = Field(default_factory=list)


class CreatePromptVersionIn(CamelModel):
    system_prompt: str = Field(..., alias="systemPrompt", min_length=5, max_length=8000)
    temperature: float = Field(..., ge=0.0, le=1.0)
    max_tokens: int = Field(..., alias="maxTokens", ge=100, le=4096)
    note: str | None = Field(default=None, max_length=300)


class RestorePromptVersionIn(CamelModel):
    version: str = Field(..., min_length=2, max_length=24)


class UpdateAiConfigIn(CamelModel):
    assistant_enabled: bool | None = Field(default=None, alias="assistantEnabled")
    model_name: str | None = Field(default=None, alias="modelName", max_length=160)
    daily_token_budget: int | None = Field(
        default=None, alias="dailyTokenBudget", ge=10000, le=10000000
    )
    max_tool_calls_per_turn: int | None = Field(
        default=None, alias="maxToolCallsPerTurn", ge=1, le=10
    )
    pii_redaction_enabled: bool | None = Field(
        default=None, alias="piiRedactionEnabled"
    )
    allow_order_lookup: bool | None = Field(default=None, alias="allowOrderLookup")
    allow_human_handoff: bool | None = Field(default=None, alias="allowHumanHandoff")


class AiConfigOut(CamelModel):
    assistant_enabled: bool = Field(..., alias="assistantEnabled")
    model_name: str = Field(..., alias="modelName")
    daily_token_budget: int = Field(..., alias="dailyTokenBudget")
    max_tool_calls_per_turn: int = Field(..., alias="maxToolCallsPerTurn")
    pii_redaction_enabled: bool = Field(..., alias="piiRedactionEnabled")
    allow_order_lookup: bool = Field(..., alias="allowOrderLookup")
    allow_human_handoff: bool = Field(..., alias="allowHumanHandoff")
    mode: Literal["mock", "live"] = "mock"


class AiUsageLogOut(CamelModel):
    id: str
    timestamp: datetime
    session_id: str = Field(..., alias="sessionId")
    surface: str
    user_type: str = Field(..., alias="userType")
    intent: str
    model: str
    tools_used: list[str] = Field(..., alias="toolsUsed")
    prompt_tokens: int = Field(..., alias="promptTokens")
    completion_tokens: int = Field(..., alias="completionTokens")
    latency_ms: int = Field(..., alias="latencyMs")
    estimated_cost_cents: int = Field(..., alias="estimatedCostCents")
    handed_off: bool = Field(..., alias="handedOff")
    status: str
    query_preview: str = Field(..., alias="queryPreview")


class AiAdminOverviewOut(CamelModel):
    kpis: dict[str, Any]
    surface_breakdown: list[dict[str, Any]] = Field(..., alias="surfaceBreakdown")
    daily_trend: list[dict[str, Any]] = Field(..., alias="dailyTrend")
    config: AiConfigOut
    usage_logs: list[AiUsageLogOut] = Field(..., alias="usageLogs")
