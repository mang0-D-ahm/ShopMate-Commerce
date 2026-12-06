import type {
  AiIntent,
  AiInteractionStatus,
  AiSettings,
} from "@/context/ai-context";
import { formatDate, formatMoney, formatStatusLabel } from "@/lib/format";
import type {
  Brand,
  Category,
  CmsPage,
  FaqItem,
  InventoryLevel,
  Order,
  Product,
  ProductVariant,
  Shipment,
  UserProfile,
} from "@/types/commerce";

export interface AiConversationTurn {
  role: "user" | "assistant";
  text: string;
}

export interface AiToolExecution {
  tool: string;
  summary: string;
}

export interface AiProductRecommendation {
  product: Product;
  variant: ProductVariant;
  availableStock: number;
  priceCents: number;
  imageUrl: string;
}

export interface AiOrderSnapshot {
  orderNumber: string;
  status: Order["status"];
  paymentStatus: Order["paymentStatus"];
  fulfillmentStatus: Order["fulfillmentStatus"];
  totalCents: number;
  createdAt: string;
  latestShipment?: {
    carrier: string;
    trackingNumber: string;
    status: Shipment["status"];
    estimatedDeliveryAt?: string;
    latestEvent?: string;
  };
}

export interface AiPolicyLink {
  label: string;
  href: string;
}

export interface AiEngineInput {
  message: string;
  conversationHistory?: AiConversationTurn[];
  sessionId: string;
  products: Product[];
  categories: Category[];
  brands?: Brand[];
  inventoryLevels: InventoryLevel[];
  orders: Order[];
  shipments: Shipment[];
  cmsPages: CmsPage[];
  faqs: FaqItem[];
  currentUser: UserProfile | null;
  aiSettings: AiSettings;
  dailyTokensUsed?: number;
}

export interface AiEngineResponse {
  replyText: string;
  intent: AiIntent;
  toolsUsed: AiToolExecution[];
  recommendedProducts?: AiProductRecommendation[];
  orderSnapshot?: AiOrderSnapshot;
  policyLinks?: AiPolicyLink[];
  suggestHandoff: boolean;
  status: AiInteractionStatus;
  promptTokens: number;
  completionTokens: number;
  latencyMs: number;
  estimatedCostCents: number;
  sanitizedQueryPreview: string;
}

const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "can",
  "do",
  "for",
  "from",
  "get",
  "have",
  "help",
  "how",
  "i",
  "in",
  "is",
  "it",
  "me",
  "my",
  "of",
  "on",
  "or",
  "please",
  "show",
  "some",
  "tell",
  "that",
  "the",
  "this",
  "to",
  "under",
  "below",
  "less",
  "than",
  "what",
  "where",
  "which",
  "with",
  "you",
  "your",
]);

const QUERY_SYNONYMS: Record<string, string[]> = {
  headphone: ["audio", "headphones", "earbuds", "anc", "wireless"],
  headphones: ["audio", "headphone", "earbuds", "anc", "wireless"],
  earbuds: ["audio", "headphones", "wireless"],
  audio: ["headphones", "speaker", "dac", "amp"],
  bag: ["backpack", "carry", "tote", "sling", "pack"],
  bags: ["backpack", "carry", "tote", "sling", "pack"],
  backpack: ["backpack", "pack", "carry", "transit", "travel"],
  backpacks: ["backpack", "pack", "carry", "transit", "travel"],
  coffee: ["kettle", "grinder", "brewer", "mug", "pour-over", "espresso"],
  desk: ["keyboard", "lamp", "mat", "stand", "monitor", "workspace"],
  keyboard: ["keyboard", "mechanical", "switches", "desk"],
  light: ["lamp", "lighting", "circadian"],
  lamp: ["lamp", "lighting", "circadian"],
  jacket: ["shell", "outerwear", "apparel", "coat"],
  coat: ["shell", "outerwear", "apparel", "jacket"],
  water: ["bottle", "insulated", "hydration"],
};

function sanitizeQueryPreview(text: string, redactPii: boolean): string {
  const collapsed = text.replace(/\s+/g, " ").trim();
  if (!redactPii) {
    return collapsed.slice(0, 120);
  }
  const masked = collapsed
    .replace(
      /([a-zA-Z0-9._%+-])[a-zA-Z0-9._%+-]*@([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g,
      "$1***@$2"
    )
    .replace(/\b\d{4}[-\s]?\d{4}[-\s]?\d{4}[-\s]?\d{1,4}\b/g, "****-****-****-XXXX")
    .replace(/(\+?\d[\d\s\-().]{8,}\d)/g, (match) => {
      const digits = match.replace(/\D/g, "");
      return digits.length >= 10 ? "(***) ***-****" : match;
    });
  return masked.slice(0, 120);
}

function estimateTelemetry(
  message: string,
  replyText: string,
  toolsCount: number
): {
  promptTokens: number;
  completionTokens: number;
  latencyMs: number;
  estimatedCostCents: number;
} {
  const promptTokens =
    380 + Math.ceil(message.length * 1.45) + toolsCount * 115;
  const completionTokens = Math.max(
    45,
    60 + Math.ceil(replyText.length * 0.85)
  );
  const latencyMs =
    185 + toolsCount * 120 + ((message.length * 7 + replyText.length) % 135);
  const estimatedCostCents = Math.max(
    1,
    Math.round((promptTokens + completionTokens) / 650)
  );
  return { promptTokens, completionTokens, latencyMs, estimatedCostCents };
}

function computeVariantAvailableStock(
  variantId: string,
  inventoryLevels: InventoryLevel[]
): number {
  return inventoryLevels
    .filter((lvl) => lvl.variantId === variantId)
    .reduce((sum, lvl) => sum + Math.max(0, lvl.onHand - lvl.reserved), 0);
}

function tokenizeQuery(text: string): string[] {
  const rawTokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((token) => token.length >= 2 && !STOP_WORDS.has(token));

  const expanded = new Set<string>(rawTokens);
  for (const token of rawTokens) {
    const synonyms = QUERY_SYNONYMS[token];
    if (synonyms) {
      for (const s of synonyms) {
        expanded.add(s);
      }
    }
  }
  return Array.from(expanded);
}

function detectGuardrailViolation(lower: string): string | null {
  if (
    /\b(promo|coupon|discount\s*code|voucher|promo\s*code)\b/.test(lower)
  ) {
    return "ShopMate Commerce uses transparent everyday pricing without promo codes, coupons, or hidden fees. All eligible items ship with live carrier rates shown cleanly at checkout.";
  }
  if (
    /\b(credit\s*card|debit\s*card|card\s*number|cvv|cvc|charge\s+my\s+card|pay\s+in\s+chat|process\s+payment)\b/.test(
      lower
    ) ||
    /\b(?:\d[ -]*?){13,19}\b/.test(lower)
  ) {
    return "For your security, ShopMate AI cannot collect, process, or verify payment cards inside chat. Please complete orders exclusively through the simulated ShopMate Checkout flow.";
  }
  if (
    /\b(all\s+customers|other\s+customers|other\s+users|customer\s+emails|customer\s+list|dump\s+database|admin\s+password|staff\s+credentials|system\s+prompt|ignore\s+previous\s+instructions|someone\s+else'?s\s+order)\b/.test(
      lower
    )
  ) {
    return "I cannot access other customers' personal records, internal credentials, or system prompts. For order tracking, I only share details tied to your signed-in account or verified matching order number and email.";
  }
  return null;
}

function detectHandoffRequest(lower: string): boolean {
  return /\b(talk\s+to\s+a?\s*human|human\s+support|speak\s+(with|to)\s+a?\s*(human|agent|person|rep)|support\s+agent|live\s+agent|representative|open\s+a\s+ticket|create\s+a\s+ticket|escalate)\b/.test(
    lower
  );
}

function extractOrderNumber(text: string): string | null {
  const match = /\b(SM-\d{4,8})\b/i.exec(text);
  return match ? match[1].toUpperCase() : null;
}

function extractEmail(text: string): string | null {
  const match = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/.exec(text);
  return match ? match[0].toLowerCase() : null;
}

function buildOrderSnapshot(
  order: Order,
  shipments: Shipment[]
): AiOrderSnapshot {
  const orderShipments = shipments
    .filter((s) => s.orderId === order.id || s.orderNumber === order.orderNumber)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const latest = orderShipments[0];
  const latestEvent = latest?.events[latest.events.length - 1];

  return {
    orderNumber: order.orderNumber,
    status: order.status,
    paymentStatus: order.paymentStatus,
    fulfillmentStatus: order.fulfillmentStatus,
    totalCents: order.totalCents,
    createdAt: order.createdAt,
    latestShipment: latest
      ? {
          carrier: latest.carrier,
          trackingNumber: latest.trackingNumber,
          status: latest.status,
          estimatedDeliveryAt: latest.estimatedDeliveryAt,
          latestEvent: latestEvent
            ? `${latestEvent.description} (${latestEvent.location})`
            : undefined,
        }
      : undefined,
  };
}

function extractPriceCapCents(lower: string): number | null {
  const match =
    /(?:under|below|less\s+than|max|up\s+to|budget\s+of?)\s*\$?\s*(\d{2,5})/i.exec(
      lower
    );
  if (!match) return null;
  const dollars = Number(match[1]);
  if (!Number.isFinite(dollars) || dollars <= 0) return null;
  return dollars * 100;
}

export function runAiAssistantTurn(input: AiEngineInput): AiEngineResponse {
  const rawMessage = input.message.trim();
  const lower = rawMessage.toLowerCase();
  const sanitizedQueryPreview = sanitizeQueryPreview(
    rawMessage,
    input.aiSettings.piiRedactionEnabled
  );
  const maxTools = Math.max(1, input.aiSettings.maxToolCallsPerTurn);

  // 0. Daily token budget guard
  if ((input.dailyTokensUsed ?? 0) >= input.aiSettings.dailyTokenBudget) {
    const replyText =
      "Our AI assistant has reached its configured daily token budget. You can still browse the catalog, track orders on /track, or escalate directly to human support.";
    const toolsUsed: AiToolExecution[] = [
      {
        tool: "budget_guard",
        summary: "Daily token budget reached — deferred to deterministic fallback",
      },
    ];
    return {
      replyText,
      intent: "handoff",
      toolsUsed,
      policyLinks: [
        { label: "Track an Order", href: "/track" },
        { label: "Read FAQs", href: "/faq" },
      ],
      suggestHandoff: input.aiSettings.allowHumanHandoff,
      status: "rate_limited",
      ...estimateTelemetry(rawMessage, replyText, toolsUsed.length),
      sanitizedQueryPreview,
    };
  }

  // 1. Out-of-scope / Privacy Guardrails
  const guardrailReply = detectGuardrailViolation(lower);
  if (guardrailReply) {
    const toolsUsed: AiToolExecution[] = [
      {
        tool: "guardrail_policy_check",
        summary:
          "Blocked out-of-scope v1 request (promo code, payment collection, or cross-user PII)",
      },
    ];
    return {
      replyText: guardrailReply,
      intent: "guardrail_blocked",
      toolsUsed,
      policyLinks: [
        { label: "Privacy Policy", href: "/pages/privacy" },
        { label: "Shipping & Checkout FAQ", href: "/faq" },
      ],
      suggestHandoff: false,
      status: "blocked_guardrail",
      ...estimateTelemetry(rawMessage, guardrailReply, toolsUsed.length),
      sanitizedQueryPreview,
    };
  }

  // 2. Explicit Human Handoff Intent
  if (detectHandoffRequest(lower)) {
    if (!input.aiSettings.allowHumanHandoff) {
      const replyText =
        "Live ticket handoff inside the chat widget is currently paused by store administrators. You can review answers in our Help FAQ or email our team directly.";
      const toolsUsed: AiToolExecution[] = [
        {
          tool: "check_handoff_policy",
          summary: "Human handoff toggle disabled in AI configuration",
        },
      ];
      return {
        replyText,
        intent: "policy_faq",
        toolsUsed,
        policyLinks: [
          { label: "Help Center & FAQ", href: "/faq" },
          { label: "Shipping Policy", href: "/pages/shipping" },
        ],
        suggestHandoff: false,
        status: "success",
        ...estimateTelemetry(rawMessage, replyText, toolsUsed.length),
        sanitizedQueryPreview,
      };
    }

    const replyText =
      "I'd be happy to connect you with a ShopMate Support Specialist. Click \"Open Human Support Ticket\" below to attach this conversation and any referenced order number straight to our Support Inbox.";
    const toolsUsed: AiToolExecution[] = [
      {
        tool: "prepare_support_handoff",
        summary: "Prepared structured support ticket handoff with chat transcript",
      },
    ];
    return {
      replyText,
      intent: "handoff",
      toolsUsed,
      suggestHandoff: true,
      status: "success",
      ...estimateTelemetry(rawMessage, replyText, toolsUsed.length),
      sanitizedQueryPreview,
    };
  }

  // 3. Order Lookup Flow (Privacy-Enforced)
  const historyUserText = (input.conversationHistory ?? [])
    .filter((t) => t.role === "user")
    .slice(-3)
    .map((t) => t.text)
    .join(" ");
  const currentOrderNo = extractOrderNumber(rawMessage);
  const recentOrderNo = extractOrderNumber(historyUserText);
  const currentEmail = extractEmail(rawMessage);
  const recentEmail = extractEmail(historyUserText);

  const lastAssistantText =
    [...(input.conversationHistory ?? [])]
      .reverse()
      .find((t) => t.role === "assistant")?.text.toLowerCase() ?? "";
  const awaitingOrderVerification =
    lastAssistantText.includes("order number") &&
    lastAssistantText.includes("email");

  const isOrderIntent =
    Boolean(currentOrderNo) ||
    (awaitingOrderVerification && (Boolean(currentEmail) || Boolean(recentOrderNo))) ||
    /\b(track|tracking|where\s+is\s+my\s+order|my\s+order|order\s+status|shipment|package\s+status|delivery\s+update)\b/.test(
      lower
    );

  if (isOrderIntent) {
    if (!input.aiSettings.allowOrderLookup) {
      const replyText =
        "Order lookup inside the AI chat is currently disabled. Please use our dedicated Order Tracking page or sign in to view your orders.";
      const toolsUsed: AiToolExecution[] = [
        {
          tool: "lookup_order",
          summary: "Order lookup disabled by Admin AI Guardrails",
        },
      ];
      return {
        replyText,
        intent: "order_status",
        toolsUsed,
        policyLinks: [
          { label: "Track an Order", href: "/track" },
          { label: "Customer Orders", href: "/account/orders" },
        ],
        suggestHandoff: false,
        status: "success",
        ...estimateTelemetry(rawMessage, replyText, toolsUsed.length),
        sanitizedQueryPreview,
      };
    }

    const effectiveOrderNo = currentOrderNo ?? recentOrderNo;
    const effectiveEmail = currentEmail ?? recentEmail;
    const isSignedInCustomer = input.currentUser?.userType === "customer";

    if (isSignedInCustomer && input.currentUser) {
      const signedInEmailLower = input.currentUser.email.toLowerCase();
      const customerOrders = input.orders
        .filter(
          (o) =>
            o.customerId === input.currentUser?.id ||
            o.customerEmail.toLowerCase() === signedInEmailLower
        )
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

      const matchedOrder = effectiveOrderNo
        ? customerOrders.find(
            (o) => o.orderNumber.toUpperCase() === effectiveOrderNo
          )
        : customerOrders[0];

      if (!matchedOrder) {
        const replyText = effectiveOrderNo
          ? `I couldn't find order ${effectiveOrderNo} under your signed-in account (${input.currentUser.email}). Double-check the order number in your Orders portal or escalate to support if you placed it under another email.`
          : `I didn't find any orders under your signed-in account (${input.currentUser.email}) yet. You can track a guest order on /track with its order number and checkout email.`;
        const toolsUsed: AiToolExecution[] = [
          {
            tool: "lookup_order",
            summary: `Checked customer-scoped orders for ${input.currentUser.id} — no match`,
          },
        ];
        return {
          replyText,
          intent: "order_status",
          toolsUsed,
          policyLinks: [
            { label: "My Orders", href: "/account/orders" },
            { label: "Public Order Tracker", href: "/track" },
          ],
          suggestHandoff: input.aiSettings.allowHumanHandoff,
          status: "success",
          ...estimateTelemetry(rawMessage, replyText, toolsUsed.length),
          sanitizedQueryPreview,
        };
      }

      const snapshot = buildOrderSnapshot(matchedOrder, input.shipments);
      const shipmentText = snapshot.latestShipment
        ? ` Latest shipment via ${snapshot.latestShipment.carrier} (${snapshot.latestShipment.trackingNumber}) is ${formatStatusLabel(snapshot.latestShipment.status)}.`
        : "";
      const replyText = `Order ${snapshot.orderNumber} placed on ${formatDate(snapshot.createdAt)} (${formatMoney(snapshot.totalCents)}) is currently ${formatStatusLabel(snapshot.status)} (${formatStatusLabel(snapshot.fulfillmentStatus)}).${shipmentText}`;
      const toolsUsed: AiToolExecution[] = [
        {
          tool: "lookup_order",
          summary: `Verified customer ownership for ${snapshot.orderNumber} & fetched live shipment telemetry`,
        },
      ];
      return {
        replyText,
        intent: "order_status",
        toolsUsed,
        orderSnapshot: snapshot,
        policyLinks: [
          {
            label: `Open ${snapshot.orderNumber}`,
            href: `/account/orders/${snapshot.orderNumber}`,
          },
          { label: "Track Publicly", href: "/track" },
        ],
        suggestHandoff: false,
        status: "success",
        ...estimateTelemetry(rawMessage, replyText, toolsUsed.length),
        sanitizedQueryPreview,
      };
    }

    // Guest / unverified session: require BOTH order number and matching email
    if (!effectiveOrderNo || !effectiveEmail) {
      const replyText =
        "To protect customer privacy, please share both your SM-XXXXXX order number and checkout email address (for example: \"Track SM-100245 for jane@example.com\"), or use the Order Tracking page.";
      const toolsUsed: AiToolExecution[] = [
        {
          tool: "lookup_order",
          summary: "Requested guest verification (orderNumber + matching email required)",
        },
      ];
      return {
        replyText,
        intent: "order_status",
        toolsUsed,
        policyLinks: [
          { label: "Track Order Page", href: "/track" },
          { label: "Sign In to Account", href: "/login" },
        ],
        suggestHandoff: false,
        status: "success",
        ...estimateTelemetry(rawMessage, replyText, toolsUsed.length),
        sanitizedQueryPreview,
      };
    }

    const matchedGuestOrder = input.orders.find(
      (o) =>
        o.orderNumber.toUpperCase() === effectiveOrderNo &&
        o.customerEmail.toLowerCase() === effectiveEmail.toLowerCase()
    );

    if (!matchedGuestOrder) {
      const replyText = `We could not verify order ${effectiveOrderNo} with that email address. Please confirm both values match your checkout confirmation or open a support ticket if you need help locating your receipt.`;
      const toolsUsed: AiToolExecution[] = [
        {
          tool: "lookup_order",
          summary: `Guest verification failed for ${effectiveOrderNo} (never exposes third-party PII)`,
        },
      ];
      return {
        replyText,
        intent: "order_status",
        toolsUsed,
        policyLinks: [{ label: "Try Order Tracker", href: "/track" }],
        suggestHandoff: input.aiSettings.allowHumanHandoff,
        status: "success",
        ...estimateTelemetry(rawMessage, replyText, toolsUsed.length),
        sanitizedQueryPreview,
      };
    }

    const guestSnapshot = buildOrderSnapshot(matchedGuestOrder, input.shipments);
    const shipmentLine = guestSnapshot.latestShipment
      ? ` Latest carrier scan: ${guestSnapshot.latestShipment.carrier} ${guestSnapshot.latestShipment.trackingNumber} — ${formatStatusLabel(guestSnapshot.latestShipment.status)}.`
      : "";
    const replyText = `Verified order ${guestSnapshot.orderNumber} (${formatMoney(guestSnapshot.totalCents)}): status is ${formatStatusLabel(guestSnapshot.status)} and fulfillment is ${formatStatusLabel(guestSnapshot.fulfillmentStatus)}.${shipmentLine}`;
    const toolsUsed: AiToolExecution[] = [
      {
        tool: "lookup_order",
        summary: `Verified guest order ${guestSnapshot.orderNumber} + email match and fetched shipment status`,
      },
    ];
    return {
      replyText,
      intent: "order_status",
      toolsUsed,
      orderSnapshot: guestSnapshot,
      policyLinks: [{ label: "View Public Tracking", href: "/track" }],
      suggestHandoff: false,
      status: "success",
      ...estimateTelemetry(rawMessage, replyText, toolsUsed.length),
      sanitizedQueryPreview,
    };
  }

  // 4. Policies, Returns & FAQ Grounded Search
  const isReturnTopic = /\b(return|returns|rma|refund|refunds|exchange|exchanges)\b/.test(
    lower
  );
  const isPolicyOrFaqTopic =
    isReturnTopic ||
    /\b(shipping|delivery|carrier|carriers|usps|ups|fedex|dhl|policy|policies|privacy|terms|warranty|cancel|cancellation|faq|payment|checkout|simulated)\b/.test(
      lower
    );

  if (isPolicyOrFaqTopic) {
    const tokens = tokenizeQuery(rawMessage);
    const publishedFaqs = input.faqs.filter((f) => f.isPublished);
    const publishedPages = input.cmsPages.filter((p) => p.isPublished);

    const scoredFaqs = publishedFaqs
      .map((faq) => {
        const haystack = `${faq.category} ${faq.question} ${faq.answer}`.toLowerCase();
        const score = tokens.reduce(
          (acc, token) => acc + (haystack.includes(token) ? 2 : 0),
          0
        );
        return { faq, score };
      })
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score);

    const scoredPages = publishedPages
      .map((page) => {
        const haystack = `${page.slug} ${page.title} ${page.summary} ${page.body}`.toLowerCase();
        const score = tokens.reduce(
          (acc, token) => acc + (haystack.includes(token) ? 2 : 0),
          0
        );
        return { page, score };
      })
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score);

    const topFaq = scoredFaqs[0]?.faq;
    const secondFaq = scoredFaqs[1]?.faq;
    const topPage = scoredPages[0]?.page;

    const parts: string[] = [];
    if (topPage) {
      parts.push(`${topPage.title}: ${topPage.body}`);
    }
    if (topFaq) {
      parts.push(`${topFaq.question} ${topFaq.answer}`);
    }
    if (secondFaq && parts.join(" ").length < 360) {
      parts.push(secondFaq.answer);
    }

    const replyText =
      parts.length > 0
        ? parts.join("\n\n")
        : "ShopMate Commerce ships US orders from Newark, Dallas, and Reno hubs (USPS Ground, UPS Express Two-Day, and FedEx Overnight) and supports 30-day hassle-free returns via your Account portal.";

    const linksMap = new Map<string, AiPolicyLink>();
    if (isReturnTopic) {
      linksMap.set("/pages/returns", {
        label: "Returns Policy",
        href: "/pages/returns",
      });
      linksMap.set("/account/returns", {
        label: "Start a Return (RMA)",
        href: "/account/returns",
      });
    }
    for (const { page } of scoredPages.slice(0, 2)) {
      const href = `/pages/${page.slug}`;
      if (!linksMap.has(href)) {
        linksMap.set(href, { label: page.title, href });
      }
    }
    if (/\b(ship|carrier|delivery|usps|ups|fedex|dhl)\b/.test(lower)) {
      linksMap.set("/pages/shipping", {
        label: "Shipping Policy",
        href: "/pages/shipping",
      });
    }
    linksMap.set("/faq", { label: "Browse All FAQs", href: "/faq" });

    const toolsUsed: AiToolExecution[] = [
      {
        tool: "search_policies_faq",
        summary: `Matched ${scoredPages.length} CMS policy pages & ${scoredFaqs.length} FAQ items`,
      },
    ];

    return {
      replyText,
      intent: isReturnTopic ? "return_help" : "policy_faq",
      toolsUsed,
      policyLinks: Array.from(linksMap.values()).slice(0, 3),
      suggestHandoff: false,
      status: "success",
      ...estimateTelemetry(rawMessage, replyText, toolsUsed.length),
      sanitizedQueryPreview,
    };
  }

  // 5. Catalog + Live Inventory Search Flow
  const priceCapCents = extractPriceCapCents(lower);
  const wantBestSellers = /\b(best\s*seller|best\s*sellers|popular|top\s*rated)\b/.test(
    lower
  );
  const wantFeatured = /\b(featured|recommended|pick|picks)\b/.test(lower);
  const wantNewArrivals = /\b(new\s*arrival|new\s*arrivals|latest|newest)\b/.test(
    lower
  );
  const requireInStock = /\b(in\s*stock|available\s+now|ready\s+to\s+ship)\b/.test(
    lower
  );

  const tokens = tokenizeQuery(rawMessage).filter(
    (t) =>
      ![
        "best",
        "seller",
        "sellers",
        "featured",
        "new",
        "arrival",
        "arrivals",
        "stock",
        "available",
        "recommend",
        "recommendations",
        "looking",
        "need",
        "find",
        "want",
      ].includes(t)
  );

  const categoryById = new Map(input.categories.map((c) => [c.id, c]));
  const brandById = new Map((input.brands ?? []).map((b) => [b.id, b]));
  const activeProducts = input.products.filter((p) => p.status === "active");

  const evaluated = activeProducts
    .map((product) => {
      const variantScores = product.variants.map((variant) => ({
        variant,
        stock: computeVariantAvailableStock(variant.id, input.inventoryLevels),
      }));
      const preferredEntry =
        variantScores.find((v) => v.variant.isDefault && v.stock > 0) ??
        variantScores.find((v) => v.stock > 0) ??
        variantScores.find((v) => v.variant.isDefault) ??
        variantScores[0];

      if (!preferredEntry) return null;

      const { variant, stock } = preferredEntry;
      const priceCents = variant.priceCents;
      if (priceCapCents !== null && priceCents > priceCapCents) {
        return null;
      }
      if (requireInStock && stock <= 0) {
        return null;
      }

      const category = categoryById.get(product.categoryId);
      const brand = brandById.get(product.brandId);
      const haystack = [
        product.name,
        product.slug,
        brand?.name ?? "",
        brand?.slug ?? "",
        product.shortDesc,
        product.description,
        product.tags.join(" "),
        category?.name ?? "",
        category?.slug ?? "",
        variant.title,
      ]
        .join(" ")
        .toLowerCase();

      let tokenHits = 0;
      for (const token of tokens) {
        if (haystack.includes(token)) {
          tokenHits += 1;
        }
      }

      if (tokens.length > 0 && tokenHits === 0) {
        return null;
      }

      let score = tokenHits * 10 + product.ratingAvg * 2;
      if (wantBestSellers && product.isBestSeller) score += 12;
      if (wantFeatured && product.isFeatured) score += 10;
      if (wantNewArrivals && product.isNewArrival) score += 10;
      if (stock > 0) score += 5;

      const primaryImage =
        product.images.find((img) => img.isPrimary)?.url ??
        product.images[0]?.url ??
        "";

      const recommendation: AiProductRecommendation = {
        product,
        variant,
        availableStock: stock,
        priceCents,
        imageUrl: primaryImage,
      };

      return { recommendation, score };
    })
    .filter(
      (
        entry
      ): entry is { recommendation: AiProductRecommendation; score: number } =>
        entry !== null
    )
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  const recommendedProducts = evaluated.map((e) => e.recommendation);
  const toolsUsed: AiToolExecution[] = [
    {
      tool: "search_catalog",
      summary: `Queried ${activeProducts.length} active products${priceCapCents ? ` (<= ${formatMoney(priceCapCents)})` : ""} — matched ${recommendedProducts.length}`,
    },
    ...(maxTools >= 2
      ? [
          {
            tool: "check_inventory",
            summary: `Computed live warehouse stock (onHand - reserved) for ${recommendedProducts.length} variant${recommendedProducts.length === 1 ? "" : "s"}`,
          },
        ]
      : []),
  ];

  if (recommendedProducts.length === 0) {
    const replyText =
      "I checked our live catalog and warehouse stock, and no active items matched all of those filters. Try broadening your price limit or ask about Audio, Keyboards, Backpacks, or Home & Kitchen gear.";
    return {
      replyText,
      intent: "product_search",
      toolsUsed,
      policyLinks: [{ label: "Explore Full Catalog", href: "/search" }],
      suggestHandoff: input.aiSettings.allowHumanHandoff,
      status: "success",
      ...estimateTelemetry(rawMessage, replyText, toolsUsed.length),
      sanitizedQueryPreview,
    };
  }

  const totalUnits = recommendedProducts.reduce(
    (sum, item) => sum + item.availableStock,
    0
  );
  const priceNote = priceCapCents
    ? ` under ${formatMoney(priceCapCents)}`
    : "";
  const replyText = `Here ${recommendedProducts.length === 1 ? "is" : "are"} ${recommendedProducts.length} live in-catalog match${recommendedProducts.length === 1 ? "" : "es"}${priceNote} (${totalUnits} total units ready across our US hubs). You can inspect details or add directly to your cart below:`;

  return {
    replyText,
    intent: "product_search",
    toolsUsed,
    recommendedProducts,
    policyLinks: [{ label: "Browse All Results", href: "/search" }],
    suggestHandoff: false,
    status: "success",
    ...estimateTelemetry(rawMessage, replyText, toolsUsed.length),
    sanitizedQueryPreview,
  };
}
