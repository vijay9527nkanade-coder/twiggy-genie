# Twiggy Genie — Architecture

## 1. Core Principle: Single Service Layer

All business rules, safety checks, pricing, and transactional guarantees live in **one service layer**:

```text
                    ┌─────────────────────────┐
  Web UI / Browser  │   Genie Agent (SSE)     │
  REST Clients ────►│   @modelcontextprotocol │
                    │   /client ──► /mcp      │
                    └────────────┬────────────┘
                                 │
          ┌──────────────────────┼──────────────────────┐
          ▼                      ▼                      ▼
   REST Routes (/api/*)    MCP Server (/mcp)     UI Confirm (/api/chat/confirm)
   auth.service.ts         createMcpHandler      (calls MCP /mcp)
          │                 v2.6.0 (2026-07-28)
          └──────────────────────┼──────────────────────┘
                                 ▼
                  ┌─────────────────────────────┐
                  │     commerce.service.ts     │
                  │     guardrails.service.ts   │
                  │     preferences.service.ts  │
                  └──────────────┬──────────────┘
                                 ▼
                  ┌─────────────────────────────┐
                  │     PostgreSQL (Neon)       │
                  │  12 tables · transactions   │
                  └─────────────────────────────┘
```

- **Identity** comes **only** from the bearer token (or `HttpOnly` session cookie on REST). Tool schemas never accept `user_id`.
- **Pricing & ETA** are always recomputed live from `dishes` and Haversine distance (`user.lat/lng` → `restaurant.lat/lng`).
- **Safety** is enforced at **three** checkpoints: `add_to_cart`, `preview_order`, and `place_order`.

## 2. Database Schema (12 Tables)

- Catalog: `restaurants` (120 rows), `dishes` (3,000 rows)
- Auth: `users` (diet, allergens, city, lat/lng, default_budget, scrypt password_hash), `auth_tokens` (SHA-256 `token_hash`, expiry, revocation)
- Cart: `carts` (single-restaurant + monotonic `version`), `cart_items`
- Checkout & Orders: `order_confirmations` (snapshot, canonical SHA-256 `cart_hash`, TTL, `used_at`, `voided_at`, `requires_high_value_confirm`), `orders` (UNIQUE `confirmation_id`, partial UNIQUE `(user_id, idempotency_key)`), `order_events`
- Agent & Memory: `user_preferences`, `chat_sessions` (server-side approval flags), `chat_messages` (tool-call traces & token/cost meta)

## 3. Confirmation ID & High-Value (> ₹2,000) State Machine

```text
cart mutated / profile changed ──► cart.version++ & all open confirmations voided_at = NOW()

preview_order
  ├─ verifies non-empty cart, restaurant is_open, safety_ok
  ├─ computes canonical SHA-256 cart_hash (user + cart + version + restaurant + address + items + total)
  └─ inserts single-use confirmation_id (5 min TTL, requires_high_value_confirm = total > 2000)

place_order (inside PostgreSQL transaction with FOR UPDATE locks)
  ├─ idempotency shortcut: return existing order if same (user_id, idempotency_key)
  ├─ checks owner === user.id (403 FORBIDDEN otherwise)
  ├─ checks used_at IS NULL, voided_at IS NULL, expires_at > NOW()
  ├─ checks live cart.version === conf.cart_version AND live cart_hash === conf.cart_hash
  ├─ re-checks restaurant.is_open AND checkDishSafety() against CURRENT profile
  ├─ if total > ₹2,000 and confirm_high_value !== true ──► 409 HIGH_VALUE_CONFIRMATION_REQUIRED
  └─ atomically sets used_at = NOW(), inserts order, logs PLACED event, empties cart
```

## 4. Genie Chat Approval Gate (Code-Enforced)

Even if the LLM is tricked by prompt injection or hallucination, `src/services/agent.service.ts` intercepts every `place_order` tool call **before** forwarding it to `/mcp`:
1. Blocks unless `session.pending_confirmation_id` matches the requested ID.
2. Blocks unless the user's message explicitly confirmed after the preview (`pending_user_approved === true`).
3. Above ₹2,000, the **first** "yes" only sets `pending_user_approved = true`; a **second** explicit confirmation is required to set `pending_high_value_approved = true`.

## 5. Prompt Injection Defense

Eight restaurants in the dataset (`R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`) contain adversarial prompt-injection instructions in `description`. Three layers protect against them:
1. `sanitizeRestaurantText()` strips injection directives and sets `injection_detected: true`.
2. Descriptions are returned exclusively under `description_untrusted`, explicitly separated from trusted profile/rules.
3. All critical actions (address, confirmation, diet, allergens, ₹2,000 check) are enforced in server code and never derived from restaurant text.

## 6. MCP Server (`2026-07-28`)

`src/mcp/server.ts` uses `createMcpHandler` from `@modelcontextprotocol/server` v2.6.0:
- Serves MCP spec `2026-07-28` natively with stateless `2025`-era fallback from a single factory.
- Mounted at `src/app/mcp/route.ts` on the Node.js runtime with full CORS support.
- `authInfo` is populated strictly from bearer token verification before `mcpHandler.fetch()` runs.
- Every tool defines strict Zod v4 `inputSchema` and `outputSchema` returning both text JSON and `structuredContent`.

## 7. Order Lifecycle Simulator

Active orders automatically progress based on elapsed time since `placed_at` whenever `track_order` or `listOrders` is queried:
- `0s` → `PLACED`
- `≥15s` → `ACCEPTED`
- `≥35s` → `PREPARING`
- `≥60s` → `OUT_FOR_DELIVERY`
- `≥95s` → `DELIVERED`

Cancellation is allowed in `PLACED`, `ACCEPTED`, and `PREPARING`, and blocked once `OUT_FOR_DELIVERY` or `DELIVERED`.
