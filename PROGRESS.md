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

- [x] **Live M6 Eval Harness (`npm run eval -- --limit=30`):** Ran **30 / 40 intents** live end-to-end via `gemini/gemini-3.5-flash-lite` + `@modelcontextprotocol/client` + `/mcp` + Neon Postgres. Raw: **21/30 (70%)** (7 free-tier Gemini `429` + 1 transient Neon DNS blip); completed intents: **21/22 (95.5%)**, **0 allergen violations, 0 diet violations, 0 prompt-injection failures, 0 unauthorized orders**, avg 2.27 tool calls, avg 8,352 ms latency, total cost `$0.0329`. Saved to `evals/results.json` and documented in `README.md`.
- [x] **Gemini 3.5 Flash Lite Fixes:** Fixed `exclusiveMinimum` Zod v4 JSON Schema incompatibility in `src/lib/llm.ts`, added `thoughtSignature` preservation for Gemini 3.x multi-turn function calling, added `429`/`503` backoff retries, and updated budget prompt for delivery + 5% GST.

## Remaining Optional Actions

- [x] **GitHub Public Repo:** Pushed to `https://github.com/vijay9527nkanade-coder/twiggy-genie` (`master`).
- [x] **Vercel Production Deploy:** Live at `https://twiggy-genie-ecru-three.vercel.app` (MCP at `/mcp`). `DATABASE_URL` and `GEMINI_API_KEY` stored as Secrets. **13/13 live MCP red-team checks PASSED against production!**
- [ ] **Optional `BRIEF.md` Check:** Copy `BRIEF.md` into the repo if there are extra brief-specific items beyond this prompt.
- [ ] **Optional clean 40/40 Eval Re-run:** Wait ~1 min for free-tier quota reset (or upgrade Gemini tier) and run `npm run eval -- --limit=40` with updated `eval.mts` + prompt.
- [ ] **Security Reminder:** Rotate the Gemini API key shared in chat after submission, and enable 2FA on Vercel (`https://vercel.com/account/settings/authentication?setup=authenticator`).
