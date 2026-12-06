# ShopMate Commerce

A full-featured, curated e-commerce storefront, customer self-service portal, multi-warehouse operations admin console, and tool-grounded AI shopping concierge built with **Next.js 16 (App Router + Cache Components)**, **React 19**, **Tailwind CSS v4**, **shadcn/ui**, and **Recharts**.

---

## Platform Overview

ShopMate Commerce separates commerce responsibilities cleanly across four cohesive modules:

1. **Storefront (`/`, `/c/[slug]`, `/p/[slug]`, `/search`, `/cart`, `/checkout`, `/track`, `/faq`, `/pages/[slug]`)**
   - Multi-facet catalog exploration (`q`, category, brand, USD price bounds, rating, in-stock filter, sort modes) with typeahead search and SSR/Cache Components `<Suspense>` boundaries.
   - Inventory-validated slide-over Quick Cart (`QuickCart`) and simulated no-gateway US checkout supporting multi-carrier shipping options (`USPS`, `UPS`, `FedEx`, `DHL`), idempotent order creation, and guest tracking.

2. **Customer Self-Service Portal (`/account/*`)**
   - Strict customer-vs-staff session separation (`AccountShell`) with Overview Dashboard (`/account`), Orders & Split Shipment Tracking (`/account/orders`, `/account/orders/[orderNumber]`), 3-step RMA Request Wizard & Return Lifecycle (`/account/returns`, `/account/returns/[rmaNumber]`), Wishlist (`/account/wishlist`), US Address Book (`/account/addresses`), Reviews (`/account/reviews`), Support Tickets (`/account/tickets`, `/account/tickets/[ticketId]`), and Profile/CCPA JSON Export (`/account/profile`).

3. **Operations & Governance Admin Portal (`/admin/*`)**
   - MFA-gated authentication (`/admin/login`) with 7 RBAC staff roles (`super_admin`, `store_manager`, `catalog`, `inventory`, `fulfillment`, `support`, `analyst`) and a live Demo Role Switcher plus `Cmd/Ctrl + K` Command Palette (`CommandPalette`).
   - Full CRUD operations across Catalog & Taxonomy (`/admin/products`, `/admin/catalog`), Multi-Hub Inventory & Transfers (`/admin/inventory`, `/admin/warehouses` across `EWR-01`, `DFW-02`, `RNO-03`), Orders, Split Shipments & 11-State RMAs (`/admin/orders`, `/admin/shipments`, `/admin/returns`), Customers 360 & PII Masking (`/admin/customers`), Reviews/Q&A Moderation (`/admin/moderation`), Support Inbox (`/admin/tickets`), CMS/Banners/FAQs (`/admin/cms`), Recharts Analytics & CSV Exports (`/admin/reports`), Staff & RBAC Matrix (`/admin/staff`), Append-Only Audit Ledger (`/admin/audit-logs`), Store Settings (`/admin/settings`), and AI Governance (`/admin/ai`).

4. **Tool-Grounded Storefront AI Shopping Assistant (`AiAssistantWidget` + `/admin/ai`)**
   - Deterministic, zero-API-key tool execution engine (`src/lib/ai-assistant-engine.ts`) designed so a FastAPI `/v1/ai/chat` backend can drop in seamlessly.
   - Executes live catalog + warehouse stock checks (`search_catalog`, `check_inventory`), privacy-enforced order lookup (`lookup_order` — customer-scoped or guest `SM-XXXXXX` + email verified), CMS/FAQ policy grounding (`search_policies_faq`), prompt/PII guardrails, and one-click Support Ticket escalation (`aiHandoff: true`) attaching formatted chat transcripts directly into `/admin/tickets`.

---

## Tech Stack & Architectural Highlights

- **Framework**: Next.js `16.5.0` App Router with `cacheComponents: true` & `partialPrefetching: true`, React `19.3.1`, TypeScript `^5`
- **Styling & UI**: Tailwind CSS `^4.3.3`, shadcn/ui primitives (Radix UI + Lucide icons + Sonner toasts), Inter + Geist Mono typography
- **Visualizations**: Recharts `^3.11.3` (`AreaChart`, `BarChart`) across Operations Dashboard, Reports, and AI Telemetry
- **Integer-Cent Monetary Math**: All product prices, shipping fees, order subtotals, refunds, and AI costs are stored as integer USD cents (`formatMoney()`) to prevent floating-point drift
- **Enforced State Machines**: Explicit transition matrices in `src/lib/commerce-rules.ts` for 9-state Orders (`ALLOWED_ORDER_TRANSITIONS`) and 11-state RMAs (`ALLOWED_RETURN_TRANSITIONS`)
- **Hydration-Safe Local Persistence**: Every client store (`auth`, `cart`, `orders`, `returns`, `tickets`, `catalog`, `inventory`, `content`, `admin-system`, `ai`, plus customer hooks) uses `React.useSyncExternalStore` with cached snapshots and referentially stable `getServerSnapshot` functions so SSR and client hydration never mismatch
- **Backend Swap Readiness**: Centralized domain types (`src/types/commerce.ts`), seeded fixture data (`src/data/mock-db.ts`), and modular engine/API boundaries allow incremental replacement with PostgreSQL/FastAPI endpoints

---

## Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Run local development server
npm run dev

# 3. Verify linting, TypeScript types, and production build
npm run lint
npx tsc --noEmit
npm run build

# 4. Serve production build locally
npm run start
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

---

## Demo Credentials & Testing Guide

### Customer Portal (`/login` -> `/account`)
- **Email**: `customer@example.com`
- **Password**: `ShopMateDemo123!`
- *(Use the one-click "Fill Demo Customer" button on `/login` for instant sign-in.)*

### Admin Portal (`/admin/login` -> `/admin`)
- **Email**: `superadmin@example.com`
- **Password**: `StaffPortalDemo123!`
- **2FA / TOTP Code**: Enter any 6 digits (for example, `123456`)
- **RBAC Role Switcher**: Once signed in, use the top bar role selector inside `AdminShell` to preview all 7 roles (`super_admin`, `store_manager`, `catalog`, `inventory`, `fulfillment`, `support`, `analyst` with automatic PII masking and read-only enforcement).
- **Command Palette**: Press `Cmd + K` (macOS) or `Ctrl + K` (Windows/Linux) anywhere inside `/admin` to jump across pages, orders, SKUs, and customers.

### Guest Order Tracking (`/track` & Storefront AI Widget)
Try tracking these pre-seeded orders as a guest:
- `SM-100245` with email `customer@example.com`
- `SM-100244` with email `customer@example.com`
- `SM-100243` with email `julian.mercer@example.com`
- `SM-100246` with email `naomi.takahashi@example.com`

### Resetting Demo Data
To restore every `shopmate_*_v1` local store back to its pristine seeded state after QA or live demos:
1. Sign in as `super_admin` and open `/admin/settings`.
2. Switch to the **Security & Privacy** tab.
3. Click **Reset Demo Data** in the danger-zone card and confirm to clear modified local keys and reload.
