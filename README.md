# ShopMate Commerce

Full-stack omnichannel retail commerce platform built with **Next.js 16 (App Router, TypeScript, Tailwind CSS, shadcn/ui)**, **FastAPI + PostgreSQL (sync SQLAlchemy 2.0 + Alembic)**, and the **ChatterMate.ai Gateway**.

---

## Architecture Overview

| Layer | Technology | Highlights |
| --- | --- | --- |
| **Frontend** | Next.js 16.5, React 19, TypeScript, Tailwind v4 | Dual-mode data layer (`mock` localStorage demo or `api` live FastAPI), React `<Suspense>` boundaries (`cacheComponents: true`), Recharts analytics, right-side AI drawers |
| **Backend API** | FastAPI, SQLAlchemy 2.0 (sync `psycopg`), Alembic | Two-realm JWT HTTP-only cookies (`customer_session` vs `staff_session`), silent 15-min refresh rotation + reuse revocation, Argon2id hashing, TOTP MFA (`pyotp`), double-submit CSRF, atomic `SELECT ... FOR UPDATE` inventory reservation |
| **AI Gateway** | Isolated `ChatterMateClient` (`backend/app/ai/`) | Storefront Shopping Assistant, Customer Account Support Agent (propose-only actions), Staff Ops Copilot (`generate/product-copy`, `summarize/reviews`, `triage/return`), thread-safe 3-failure / 60s circuit breaker, daily token budget & guest caps |
| **Security** | Role-Based Access Control (7 staff roles) | Server-enforced permissions (`super_admin`, `store_manager`, `catalog`, `inventory`, `fulfillment`, `support`, `analyst`), analyst PII masking, `nh3` HTML sanitization, immutable `audit_logs` |

---

## Data Modes (`mock` vs `api`)

Copy `.env.example` to `.env.local` in the project root:

```env
# "mock" = standalone browser localStorage demo mode (default in .env.example)
# "api"  = live Next.js <-> FastAPI + PostgreSQL integration
NEXT_PUBLIC_DATA_MODE=api
NEXT_PUBLIC_API_BASE_URL=http://localhost:8000
```

- When `NEXT_PUBLIC_DATA_MODE=api`, `src/lib/api-client.ts` automatically sends `credentials: "include"`, syncs `csrf_token` into `X-CSRF-Token` on mutating requests, handles single-flight silent 401 refresh rotation, and parses RFC 9457 `application/problem+json` errors.
- When `NEXT_PUBLIC_DATA_MODE=mock`, the entire platform runs purely in browser storage with zero backend dependency.

---

## Local Setup & Commands

### 1. Backend (FastAPI + PostgreSQL)

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

Configure `backend/.env` (from `backend/.env.example`) with your PostgreSQL URL, JWT/MFA keys, and optional `CHATTERMATE_*` settings, then migrate and seed:

```powershell
# Apply all PostgreSQL migrations
alembic upgrade head

# Seed curated demo dataset ("small") or stress dataset ("all", dev/test only)
python seed.py --profile small

# Start FastAPI dev server
uvicorn app.main:app --reload --port 8000
```

Run the full backend integration test suite (`37 tests`):

```powershell
.\.venv\Scripts\pytest.exe -v
```

### 2. Frontend (Next.js 16)

```powershell
# From repo root
npm install
npm run dev
```

Verify lint, TypeScript types, and production build:

```powershell
npm run lint
npx tsc --noEmit
npm run build
```

---

## ChatterMate.ai Gateway Configuration

Out of the box, `CHATTERMATE_API_KEY` defaults to `"mock"` (and `CHATTERMATE_BASE_URL` blank), so every AI workflow across all three portals runs deterministically against live PostgreSQL data with **zero external API keys required**.

To connect a live OpenAI-compatible / ChatterMate upstream endpoint without changing application code, set these variables in `backend/.env`:

```env
CHATTERMATE_BASE_URL=https://api.chattermate.example
CHATTERMATE_CHAT_PATH=/v1/chat/completions
CHATTERMATE_AUTH_HEADER=Authorization
CHATTERMATE_AUTH_PREFIX="Bearer "
CHATTERMATE_API_KEY=your-live-key
CHATTERMATE_MODEL=chattermate-flash-v1
CHATTERMATE_TIMEOUT_S=15.0
AI_DAILY_TOKEN_BUDGET=250000
AI_GUEST_DAILY_MSGS=20
```

If the upstream endpoint experiences 3 consecutive timeouts or 5xx errors, the gateway's circuit breaker opens for 60 seconds and surfaces a graceful `"Assistant unavailable — browse or contact support."` banner across Storefront, Account, and Admin AI panels.

---

## Seeded Demo Credentials

- **Customer Account**: `customer@example.com` / `ShopMateDemo123!`
- **Super Admin Staff Account**: `superadmin@example.com` / `AdminShopMate123!` (6-digit TOTP MFA; development bypass `123456` enabled when `ALLOW_DEV_MFA_BYPASS=true`)
