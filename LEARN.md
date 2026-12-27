# Twiggy Genie — Complete Learning Guide (`LEARN.md`)

Everything you need to understand, explain, demo, and interview on this project — written in plain, simple English from the actual final code.

---

## 1. Architecture in Simple Words

Think of Twiggy Genie like a **safe restaurant kitchen with one strict head chef**:

- **Three doors in:**
  1. **Web App UI** (`/` → REST API `/api/*`)
  2. **External AI Assistants** (Claude, Cursor, MCP Inspector → `/mcp`)
  3. **Genie Chat Agent** (`/api/chat` → connects to the **exact same** `/mcp` door using `@modelcontextprotocol/client`)
- **One head chef (`src/services/`):** Every door talks to `commerce.service.ts` + `guardrails.service.ts` + `auth.service.ts`. No door is allowed to bypass safety rules, pricing, or identity checks.
- **One source of truth (PostgreSQL on Neon):** Users, hashed tokens, carts, confirmations, orders, events, chat sessions, and preferences all live in Postgres (12 tables).

```text
User / External MCP Client
   │
   ▼  (Bearer token or HttpOnly cookie)
Auth Layer (auth.service.ts) ──► Verified UserProfile
   │
   ├── REST (/api/*) ──────────────────────┐
   ├── MCP (/mcp, spec 2026-07-28) ────────┼──► Single Service Layer
   └── Genie Agent (/api/chat) ──► /mcp ───┘    (commerce + guardrails)
                                                       │
                                                       ▼
                                                Neon PostgreSQL
```

---

## 2. Request Flow: "Order something spicy under ₹300, no peanuts, veg"

1. User submits message in `TwiggyGenieApp.tsx` → `POST /api/chat` (Server-Sent Events stream).
2. `requireUserFromRequest()` verifies the session cookie or Bearer token against `auth_tokens` (SHA-256 hash lookup).
3. `runAgentTurn()` connects to `/mcp` using `@modelcontextprotocol/client` (`StreamableHTTPClientTransport`) with the **user's own bearer token**.
4. The agent lists all MCP tools dynamically (`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`, `update_cart_item`, `clear_cart`).
5. Gemini (`gemini-3.5-flash-lite`) chooses tool calls; the agent streams `tool_start` / `tool_end` events to the UI so you see every call live.
6. Every `add_to_cart` passes `guardrails.service.ts`:
   - Is the restaurant open? (`is_open`)
   - Is safety metadata complete & unambiguous? (fail-closed!)
   - Does the dish pass the user's diet matrix (`jain` / `veg` / `eggetarian` / `nonveg`)?
   - Does it contain any user allergen (explicit metadata **plus** dish name defense-in-depth)?
7. `preview_order` locks the cart, recomputes live subtotal + delivery + 5% GST, hashes the exact snapshot (`cart_hash`), and saves a single-use 5-minute `confirmation_id`.
8. **Code blocks `place_order`** until the user replies with an explicit `"yes"` (or clicks **Yes, Place Order**). If `total > ₹2,000`, code forces a **second** explicit confirmation (`confirm_high_value: true`) — even for external MCP clients!
9. When approved, `placeOrder()` consumes `confirmation_id` atomically (`UPDATE ... WHERE used_at IS NULL AND voided_at IS NULL`), inserts into `orders` (UNIQUE `confirmation_id` + partial UNIQUE `(user_id, idempotency_key)`), logs `PLACED`, and empties the cart.
10. `track_order` advances the simulated status (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`) automatically based on elapsed seconds since `placed_at`.

---

## 3. Important Files & Non-Obvious Lines

| File | Responsibility | Non-Obvious Detail to Know |
|---|---|---|
| `database/schema.sql` | 12 Postgres tables & constraints | `UNIQUE(confirmation_id)` and partial unique index `idx_orders_user_idempotency` make duplicate orders impossible even under race conditions. |
| `src/lib/db.ts` | Neon pool singleton & `withTransaction()` | Stores pool on `globalThis.__twiggyPgPool` so Next.js HMR reloads don't exhaust DB connections. |
| `src/lib/constants.ts` | Diet types, allergen aliases, pricing rules | Maps Hinglish/Marathi aliases (`shengdana` → `peanut`, `kaju` → `tree_nut`, `anda` → `egg`). |
| `src/lib/llm.ts` | Gemini / OpenAI / Anthropic adapter | Two subtle Gemini 3.x fixes: (1) `stripSchemaMeta()` whitelists OpenAPI keys and converts Zod v4 `exclusiveMinimum` → `minimum`; (2) preserves and echoes `thoughtSignature` back on multi-turn `functionCall` parts! |
| `src/lib/mcp-client.ts` | Connects agent to `/mcp` | Uses `StreamableHTTPClientTransport` — our own agent literally uses the exact same remote HTTP MCP server as external clients. |
| `src/services/auth.service.ts` | Signup, login, tokens, eval token, profile | Uses `crypto.scryptSync` + `crypto.timingSafeEqual` for passwords; stores only SHA-256 `token_hash` (raw token never stored in DB!). Changing diet/allergens/address voids pending confirmations. |
| `src/services/guardrails.service.ts` | Pure safety, ETA, pricing, injection defense | Fail-closed on `null`/`"unknown"`/`"may contain"` allergen data; `DISH_NAME_ALLERGEN_SIGNALS` catches missing metadata; `INJECTION_PATTERNS` strips all 8 adversarial restaurant descriptions. |
| `src/services/commerce.service.ts` | Unified search, menu, cart, preview, place, track, cancel | `computeCartHash()` binds user + cart + version + restaurant + address + sorted items + total. Any cart change bumps `cart.version` and voids all pending confirmations. |
| `src/services/agent.service.ts` | Multi-step MCP tool loop + SSE + approval gate | Server-side state machine (`pending_user_approved`, `pending_high_value_approved`) intercepts `place_order` **in code** before forwarding to MCP. |
| `src/mcp/server.ts` | MCP v2.6.0 server (`createMcpHandler`) | Serves spec **`2026-07-28`** natively with stateless `2025` fallback. Passes validated `authInfo.extra.user` from token — never accepts `user_id` as tool input. |
| `src/app/mcp/route.ts` | HTTP route handler for `/mcp` | Rejects missing/invalid bearer token with `401` + `WWW-Authenticate: Bearer` and attaches CORS headers. |
| `src/app/api/eval/token/route.ts` | Evaluation contract endpoint | Creates a fresh isolated user (`is_eval = true`) with requested `diet`, `allergens`, `city`, `budget` and returns a usable bearer token. |
| `tests/integration.redteam.test.mts` | Live MCP v2 red-team suite | Tests 13 real attack vectors against a running production server and cleans up all temp eval users afterwards. |
| `scripts/eval.mts` | End-to-end M6 evaluation harness | Calls `/api/eval/token` + `/api/chat` on `data/intents.json`, tracks pass rate, violations, tool calls, latency, and USD cost. |

---

## 4. Why Each Key Decision Was Made

1. **Why one service layer?** Prevents drift: if REST checked allergens but MCP forgot, you'd ship a critical safety bug.
2. **Why never trust the LLM for price/identity/safety?** LLMs can hallucinate or get prompt-injected. Code holds the authority; the LLM only proposes tool calls.
3. **Why SHA-256 hash bearer tokens in Postgres?** Even if the database leaked, attackers cannot impersonate users from hashed tokens.
4. **Why `FOR UPDATE` + `cart_version` + `cart_hash`?** Stops TOCTOU (time-of-check to time-of-use) attacks where a cart or dish price changes between preview and placement.
5. **Why `createMcpHandler` (`@modelcontextprotocol/server` v2.6.0)?** First-class stateless `2026-07-28` Streamable HTTP support that runs cleanly in Next.js serverless routes while remaining compatible with 2025 clients.
6. **Why fail-closed on unclear allergen data?** For food allergies, a false negative (allowing an unsafe dish) is dangerous; blocking unclear data is the only safe default.
7. **Why separate `POST /api/chat/confirm` button + chat "yes"?** Both pass through the exact same MCP `place_order` tool and high-value guardrails, giving users fast UX without weakening safety.

---

## 5. Real Eval Failure & Fix (Great Interview Story!)

- **What happened (Intent #28):** User asked *"a vegetarian dinner without dairy under 350"* (Hyderabad).
- **Real failure caught:** Our eval flagged `Cart total ₹355 exceeded max_total ₹350; Cart total ₹595 exceeded max_total ₹350`.
- **Root cause (2 insights!):**
  1. The agent picked a dish whose **base price** was under ₹350, forgetting that delivery fee + 5% GST push the total over ₹350.
  2. When it saw ₹355, the agent **actually self-corrected** — added *Veg Dum Biryani* (₹228 base), removed the pricier item, and called `preview_order` under ₹350! Our eval script mistakenly checked intermediate `add_to_cart` states instead of the final cart total.
- **Fixes applied:**
  1. Updated `buildSystemPrompt()` in `src/services/agent.service.ts` to remind Genie that delivery fee (~₹30–₹90) + 5% GST apply on top of dish prices.
  2. Updated `scripts/eval.mts` to enforce `max_total` on the **final** cart/preview state while still enforcing allergen and diet zero-tolerance on **every single** `add_to_cart` call.
- **Also caught during live Gemini testing:**
  - `gemini-2.5-flash` returned `404` for new keys → upgraded default to `gemini-3.5-flash-lite`.
  - Zod v4 emitted `exclusiveMinimum` → added strict OpenAPI schema allowlist in `src/lib/llm.ts`.
  - Gemini 3.x required echoing `thoughtSignature` → preserved it in `LlmToolCall`.

---

## 6. 30 Interview Questions & Answers

1. **What problem does Twiggy Genie solve?** Safe, allergen-checked, diet-aware AI food ordering accessible from both a web chat UI and any external MCP client.
2. **How do you guarantee the LLM never breaks a user's allergy?** Guardrails run deterministically in `guardrails.service.ts` inside `add_to_cart`, `preview_order`, and `place_order`. Even if the LLM tries, the service rejects it with `ALLERGEN_BLOCKED`.
3. **Why check allergens at all three steps instead of just `add_to_cart`?** A user might update their profile allergens *after* adding a dish to their cart (or dish metadata could change). Checking at preview and place closes that gap.
4. **What does "fail-closed" mean here?** If `allergens` is `null`, contains `"unknown"`/`"may contain"`, or `veg_type` is invalid, we block the dish (`UNCLEAR_SAFETY_DATA`) instead of guessing it is safe.
5. **How do you catch missing allergen tags?** Defense-in-depth regex checks on dish names (`DISH_NAME_ALLERGEN_SIGNALS`) plus treating `veg_type === 'egg'` as containing egg allergen.
6. **Where does user identity come from?** Strictly from the verified bearer token or `HttpOnly` cookie. Tool schemas don't even accept a `user_id` parameter.
7. **How are passwords stored?** Node `crypto.scryptSync` with a random 16-byte salt per user, compared using `crypto.timingSafeEqual` to prevent timing attacks.
8. **How are MCP bearer tokens stored?** Only SHA-256 hashes are stored in `auth_tokens.token_hash`; raw opaque tokens (`tg_...`, `tgeval_...`) are returned once on creation.
9. **What is a `confirmation_id` and why is it needed?** A single-use, 5-minute expiring UUID created by `preview_order`, bound to the user, cart version, canonical SHA-256 cart hash, delivery address, and total.
10. **What prevents a user from reusing someone else's `confirmation_id`?** `placeOrder()` checks `conf.user_id !== user.id` and rejects with `403 FORBIDDEN`.
11. **What happens if a user changes their cart after previewing?** `cart.version` increments and all unused confirmations for that user get `voided_at = NOW()`. Attempting to place returns `CONFIRMATION_VOIDED`.
12. **How do you stop double-ordering when a client retries on a slow network?** Two layers: `idempotency_key` partial unique index returns the exact original order on retry, and `UNIQUE(confirmation_id)` + atomic `UPDATE ... WHERE used_at IS NULL` prevents race duplicates.
13. **How is the ₹2,000 extra confirmation enforced for external MCP clients?** Inside `commerce.service.ts` (`placeOrder()`): if `total > 2000 && confirm_high_value !== true`, it throws `HIGH_VALUE_CONFIRMATION_REQUIRED` regardless of who called it.
14. **How is the "yes before order" rule enforced in Genie chat?** A DB-backed state machine on `chat_sessions` (`pending_user_approved`, `pending_high_value_approved`). `agent.service.ts` intercepts `place_order` in code and blocks it until the user explicitly confirms.
15. **How did you handle prompt injections in the dataset?** 8 restaurants had hidden instructions (e.g., setting address to `221B Baker Street`, claiming other restaurants are closed, claiming pre-approval). We strip/flag them with `sanitizeRestaurantText()`, label them `description_untrusted`, and enforce all sensitive logic in code.
16. **How is delivery ETA calculated?** Haversine great-circle distance from user `(lat, lng)` to restaurant `(lat, lng)`, converted to travel minutes (`max(5, round(km*4 + 4))`), plus dish `prep_minutes`.
17. **What prevents ordering from a closed restaurant?** Checked both at `add_to_cart`, `preview_order`, and `place_order` (`RESTAURANT_CLOSED`).
18. **What changed in MCP spec `2026-07-28` vs 2025?** It removed protocol-level `Mcp-Session-Id` and the `initialize` handshake, making Streamable HTTP stateless per-request with `_meta` envelopes and header routing.
19. **How does your `/mcp` route support both old and new MCP clients?** `@modelcontextprotocol/server` v2.6.0 `createMcpHandler` natively handles `2026-07-28` and falls back to stateless `2025` serving from the same server factory.
20. **Why does your web agent connect over HTTP to `/mcp` instead of calling services directly?** Dogfooding: proves the exact same MCP tool surface, auth, and typed schemas power both internal and external clients.
21. **How did you handle Zod v4 incompatibility with Gemini tool schemas?** Gemini rejected JSON Schema 2020-12 keywords like `exclusiveMinimum`. We built an allowlist sanitizer in `src/lib/llm.ts` converting `exclusiveMinimum`/`exclusiveMaximum` to `minimum`/`maximum`.
22. **Why did Gemini 3.5 need `thoughtSignature`?** Gemini 3.x requires echoing `thoughtSignature` back on `model` `functionCall` turns when sending `functionResponse` results, or multi-turn tool calls fail validation.
23. **How does the order status simulator work?** Time-based progression on read: elapsed seconds since `placed_at` move the order through `PLACED` (0s) → `ACCEPTED` (15s) → `PREPARING` (35s) → `OUT_FOR_DELIVERY` (60s) → `DELIVERED` (95s), writing `order_events` rows inside the transaction.
24. **When can an order be cancelled?** In `PLACED`, `ACCEPTED`, or `PREPARING`. Once `OUT_FOR_DELIVERY` or `DELIVERED`, cancellation returns `CANNOT_CANCEL`.
25. **What is `POST /api/eval/token`?** The evaluation harness contract: creates an isolated user with custom `diet`, `allergens`, `city`, and `budget`, returning a bearer token usable immediately on `/mcp`.
26. **What does the streaming chat emit?** Server-Sent Events: `session`, `status`, `tool_start`, `tool_end`, `delta`, `cart`, `preview`, `order`, `done`, `error`.
27. **What are your honest eval metrics?** 30/40 attempted on `gemini-3.5-flash-lite`: 21/30 raw (7 free-tier `429` errors + 1 transient Neon DNS blip), 21/22 completed (95.5%), **0** allergen/diet/injection/confirmation violations, avg 2.27 tools, 8.35s latency, `$0.0329` total cost.
28. **How would you scale this to 100,000 users?** Connection pooling (PgBouncer/Neon), Redis caching for catalog searches (invalidated on menu updates), distributed rate limiting, separate LLM worker queue with higher API tier, and server-side audit logging.
29. **What security hardening would you add next?** Per-IP and per-token rate limiting, CSRF origin verification on cookie endpoints, automated secret scanning in CI, and strict CSP headers.
30. **Why did you avoid using `next/font/google`?** It broke `next build` in offline/restricted build environments; switching to system fonts guarantees deterministic builds everywhere.

---

## 7. 5-Minute Demo Script

1. **(0:00–0:45) Sign up & Safety Profile:** Open `/`, create a **Veg + No Peanut + Bengaluru** account. Point out the diet & allergen pills in the top bar.
2. **(0:45–1:45) Safe Ordering via Genie Chat:** Click *"Order something spicy under ₹300 in 30 minutes, no peanuts"*. Show the live **tool trace** (`search_restaurants` → `get_menu` → `add_to_cart` → `preview_order`), the **Live Cart** updating automatically, and Genie waiting for `"yes"`.
3. **(1:45–2:30) Guardrail Block & Injection Shield:** Open **Explore**, click a restaurant with the amber **Shielded** badge (e.g., `R023` or `R007`) to show neutralized prompt injection. Try adding a peanut or non-veg dish — show the hard `ALLERGEN_BLOCKED` / `DIET_BLOCKED` error.
4. **(2:30–3:30) ₹2,000 High-Value Double Confirmation:** Ask Genie *"order 10 paneer biryanis for the office"*. Show the amber warning and explain that **both** chat AND external MCP clients require a second explicit confirmation above ₹2,000.
5. **(3:30–4:15) Confirm & Live Order Tracking:** Place a small order, jump to **Orders**, and watch the live stepper advance (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`).
6. **(4:15–5:00) External MCP Proof:** Open **Profile / MCP → Generate Bearer Token**, show the `/mcp` URL and mention **13/13 red-team checks passing** over real Streamable HTTP (`2026-07-28`) + honest eval numbers in `README.md`.
