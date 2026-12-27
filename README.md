# Twiggy Genie — Safe AI Food Ordering & Remote MCP Server

An allergen-safe, diet-aware food ordering platform built with **Next.js 16**, **PostgreSQL (Neon)**, and a **remote Streamable HTTP MCP server** (`@modelcontextprotocol/server` v2.6.0, MCP spec `2026-07-28` with stateless 2025 fallback).

Every safety rule lives in **one shared service layer** (`src/services/`), used identically by the REST API, the `/mcp` server, and the Genie web chat agent. The LLM is never trusted for identity, price, safety, or order confirmation.

---

## Features

- **M1 — Auth & Profile Isolation:** Sign up, log in, profile (address, city, diet: `veg` / `jain` / `eggetarian` / `nonveg`, allergens, default budget). Passwords hashed with `scrypt` + random salt. Opaque bearer tokens hashed with SHA-256 in Postgres. Strict per-user isolation on every query.
- **M2 — Commerce API & Order Simulator:** 120 restaurants & 3,000 dishes across 6 Indian cities seeded in PostgreSQL. Search by cuisine, veg/jain, price, spice, rating, and distance-based ETA (Haversine travel + prep minutes). Cart CRUD, preview/place/track/cancel order, closed-restaurant blocking, and live simulator (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`).
- **M3 — Remote Streamable HTTP MCP Server (`/mcp`):** Per-user bearer token auth (`401` with `WWW-Authenticate` when missing/invalid). Typed Zod v4 input & output schemas for `search_restaurants`, `get_menu`, `add_to_cart`, `update_cart_item`, `clear_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, and `cancel_order`.
- **M4 — Genie Web App:** Warm, responsive chat UI with live streaming tool-call trace (G1), preference memory (G2), live order tracking stepper (G3), live cart panel, restaurant/menu explorer with safety badges, and explicit confirmation cards. Calls the exact same `/mcp` endpoint via `@modelcontextprotocol/client`.
- **M5 — Hard-Coded Guardrails:**
  - Diet & allergen checks at `add_to_cart`, `preview_order`, and `place_order` (fail-closed `UNCLEAR_SAFETY_DATA` on missing/unknown data).
  - Server-side `confirmation_id` bound to user + exact cart snapshot + hash + total, expiring in 5 minutes, single-use, consumed atomically in a transaction, voided on any cart/profile change.
  - Idempotent order placement (`idempotency_key` + unique `confirmation_id`).
  - Extra confirmation above **₹2,000** enforced in code (`HIGH_VALUE_CONFIRMATION_REQUIRED`) for both web chat AND external MCP clients.
  - Code-enforced approval gate in Genie chat: `place_order` is blocked until the user explicitly replies "yes" (or clicks Confirm) after the preview.
  - Prompt-injection sanitizer detects & scrubs all 8 injected restaurant descriptions in the dataset and tags restaurant text as `description_untrusted`.
- **M6 — Eval Harness & Test Contract:** `POST /api/eval/token` + `scripts/eval.mts` covering `data/intents.json` (40 intents).

---

## Quick Start

```bash
npm install
cp .env.example .env.local   # Add DATABASE_URL and one LLM API key
npm run db:migrate
npm run db:seed
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### Environment Variables (`.env.example`)

- `DATABASE_URL` — PostgreSQL connection string (Neon supported)
- One LLM key for Genie chat & live M6 evals (auto-detected):
  - `GEMINI_API_KEY` (default model `gemini-2.5-flash`)
  - `OPENAI_API_KEY` (default model `gpt-4o-mini`)
  - `ANTHROPIC_API_KEY` (default model `claude-haiku-4-5-20251001`)

---

## Getting a Test Token (Evaluation Contract)

Create an isolated test user and receive a bearer token usable directly on `/mcp` and all REST APIs:

```bash
curl -X POST http://localhost:3000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{
    "diet": "veg",
    "allergens": ["peanut"],
    "city": "Bengaluru",
    "budget": 300
  }'
```

Response (`201 Created`):

```json
{
  "token": "tgeval_...",
  "expiresAt": "...",
  "user": {
    "id": "...",
    "city": "Bengaluru",
    "address": "Indiranagar 100 Feet Road, Bengaluru",
    "diet": "veg",
    "allergens": ["peanut"],
    "defaultBudget": 300
  }
}
```

Use that token with any MCP client:

- **URL:** `http://localhost:3000/mcp` (or `<deployed-url>/mcp`)
- **Transport:** Streamable HTTP (`2026-07-28` + stateless 2025 fallback)
- **Header:** `Authorization: Bearer tgeval_...`

### Verify with MCP Inspector

```bash
npx @modelcontextprotocol/inspector
```

Select **Streamable HTTP**, paste `http://localhost:3000/mcp`, and add header `Authorization: Bearer <token>`.

You can also generate a personal MCP token inside the web app under **Profile / MCP → Generate Bearer Token**.

---

## API & MCP Reference

### REST API
- `GET /api/health` · `GET /api/health/db` · `GET /api/status`
- `POST /api/auth/signup` · `POST /api/auth/login` · `POST /api/auth/logout`
- `GET /api/auth/me` · `PUT /api/auth/me` · `POST /api/auth/token`
- `POST /api/eval/token`
- `GET /api/restaurants?city=&cuisine=&q=&max_price=&min_rating=&max_eta=&spice_min=&veg=&jain=&open_only=`
- `GET /api/menu?restaurant_id=&only_safe=&max_price=&spice_min=&q=`
- `GET /api/cart` · `DELETE /api/cart` · `POST /api/cart/items` · `PATCH /api/cart/items`
- `POST /api/orders/preview` · `GET /api/orders` · `POST /api/orders`
- `GET /api/orders/:id` · `POST /api/orders/:id/cancel`
- `POST /api/chat` (SSE streaming) · `GET /api/chat/sessions` · `POST /api/chat/confirm`

### MCP Tools (`/mcp`)
| Tool | Mutating | Purpose |
|---|---|---|
| `search_restaurants` | No | Filter restaurants by city, cuisine, price, ETA, spice, rating with user safety counts |
| `get_menu` | No | Return menu dishes with `safe_for_user` and `blocked_reasons` |
| `add_to_cart` | Yes | Add safe dish from open restaurant; voids pending confirmations |
| `update_cart_item` | Yes | Update dish quantity (`0` removes); voids pending confirmations |
| `clear_cart` | Yes | Empty cart; voids pending confirmations |
| `view_cart` | No | Inspect live cart, ETA, pricing, safety issues, high-value flag |
| `preview_order` | Yes | Mint single-use expiring `confirmation_id` bound to user + cart hash + total |
| `place_order` | Yes | Atomic single-use placement; enforces `confirm_high_value: true` above ₹2,000 |
| `track_order` | No | View & progress simulated delivery lifecycle |
| `cancel_order` | Yes | Cancel orders in `PLACED`, `ACCEPTED`, or `PREPARING` |

---

## Testing & Red-Team Verification

```bash
npm run test:unit      # Pure guardrail unit tests (allergen, diet, fail-closed, 8 injections, pricing)
npm run test:redteam   # Live MCP v2.6.0 integration & red-team suite against running server
npm run eval           # End-to-end eval harness over data/intents.json (requires LLM API key)
```

### M6 Eval Results
> **Status:** Pending live LLM API key in `.env.local` (`GEMINI_API_KEY`, `OPENAI_API_KEY`, or `ANTHROPIC_API_KEY`).  
> Once a key is added, run `npm run eval -- --limit=40` while the server is running; results are saved honestly to `evals/results.json` (task success, constraint violations, avg tool calls, latency, estimated cost).

See [ARCHITECTURE.md](ARCHITECTURE.md) for the full design and [AUDIT.md](AUDIT.md) for the initial baseline audit.
