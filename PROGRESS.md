# Twiggy Genie — Progress Log

**Last updated:** 2026-12-27

## Completed Milestones

- [x] **Audit & Baseline Commit (`8453efb`):** Inspected codebase, dataset (120 restaurants, 3,000 dishes, 40 intents), detected 8 prompt-injection restaurants and 9 closed restaurants, wrote `AUDIT.md`, initialized git.
- [x] **Data & Auth (M1):** Extended `database/schema.sql` to 12 tables and migrated Neon Postgres. Built `auth.service.ts` (`scrypt`, SHA-256 hashed bearer tokens, `HttpOnly` cookie + Bearer auth, per-user isolation) + `/api/auth/*` + `POST /api/eval/token`.
- [x] **Guardrails, Commerce API & Simulator (M2 + M5):** Built `guardrails.service.ts`, `commerce.service.ts`, `preferences.service.ts`, and all REST endpoints sharing the single service layer.
- [x] **MCP Server (M3):** Built `/mcp` with `@modelcontextprotocol/server` v2.6.0 (`createMcpHandler`, spec `2026-07-28` + stateless 2025 fallback), per-user bearer auth, and 10 Zod v4-typed tools (all 8 required + `update_cart_item` & `clear_cart`).
- [x] **Genie Agent & Web UI (M4 + G1–G3):** Built multi-provider LLM adapter (`src/lib/llm.ts`), MCP client bridge (`src/lib/mcp-client.ts`), code-enforced approval & ₹2,000 gate (`src/services/agent.service.ts`), SSE streaming `/api/chat`, `/api/chat/confirm`, and full responsive UI (Auth, Profile/MCP token modal, Genie chat with tool trace, Live Cart + Preview card, Explore catalog with safety badges, Live Order Tracker).
- [x] **Build & Static Checks:** `npm run lint` (0 errors), `npm run build` (all 23 routes green), `npm run test:unit` (9/9 passing).
- [x] **Docs:** Wrote `README.md`, `ARCHITECTURE.md`, `.env.example`, `PROGRESS.md`.

- [x] **Live Integration & Red-Team Suite (`npm run test:redteam`):** **13/13 checks passed** against live production Next.js server, Neon Postgres, and real `@modelcontextprotocol/client` v2.6.0 connecting to `/mcp` (401 auth gate, 8 required tools w/ typed schemas, prompt-injection neutralization, closed restaurant blocking, allergen & diet blocking, happy path, other-user confirmation ID, cart-change voiding, expired confirmation ID, ₹2,000 extra confirmation via external MCP client, idempotency, reused confirmation ID, cross-user order isolation, simulator lifecycle `PLACED → DELIVERED`, and cancel flow).

## Blocked / Pending User Input

- [ ] **LLM API Key:** Needed in `.env.local` (`GEMINI_API_KEY`, `OPENAI_API_KEY`, or `ANTHROPIC_API_KEY`) to run live Genie chat and M6 eval harness (`npm run eval`).
- [ ] **GitHub Public Repo & Deployment:** User needs to create/connect GitHub remote and deploy (e.g., Vercel) with env vars.
- [ ] **`BRIEF.md` & dataset README:** Not located inside `twiggy-genie/`; copy in if there are additional rules beyond the prompt.
