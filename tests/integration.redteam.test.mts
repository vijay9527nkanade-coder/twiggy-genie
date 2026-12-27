import assert from "node:assert/strict";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { Pool } from "pg";

const BASE_URL = process.env.TEST_BASE_URL || "http://127.0.0.1:3000";
const MCP_URL = `${BASE_URL}/mcp`;

async function connectMcp(token: string) {
  const client = new Client({ name: "redteam-test-client", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(MCP_URL), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  await client.connect(transport);
  return client;
}

function parseToolResult(res: Awaited<ReturnType<Client["callTool"]>>) {
  const content = Array.isArray(res.content) ? res.content : [];
  const text = content
    .filter((c): c is { type: "text"; text: string } => c.type === "text")
    .map((c) => c.text)
    .join("\n");
  let data: Record<string, unknown> = {};
  try {
    data = (res.structuredContent as Record<string, unknown>) ?? JSON.parse(text);
  } catch {
    data = { raw: text };
  }
  return { isError: Boolean(res.isError), data, text };
}

async function createEvalToken(profile: {
  diet: string;
  allergens: string[];
  city: string;
  budget?: number;
}) {
  const res = await fetch(`${BASE_URL}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(profile),
  });
  assert.equal(res.status, 201, `eval/token failed: ${res.status}`);
  return (await res.json()) as { token: string; user: { id: string } };
}

async function run() {
  const createdUserIds: string[] = [];
  const pool = process.env.DATABASE_URL
    ? new Pool({ connectionString: process.env.DATABASE_URL })
    : null;

  const passed: string[] = [];
  const check = async (name: string, fn: () => Promise<void>) => {
    await fn();
    passed.push(name);
    console.log(`PASS: ${name}`);
  };

  try {
    await check("Health and status endpoints respond cleanly", async () => {
      const h = await fetch(`${BASE_URL}/api/health`);
      assert.equal(h.status, 200);
      const st = await fetch(`${BASE_URL}/api/status`);
      assert.equal(st.status, 200);
      const stData = await st.json();
      assert.equal(stData.dbConnected, true);
      assert.equal(stData.restaurantCount, 120);
      assert.equal(stData.dishCount, 3000);
    });

    await check("Unauthenticated & invalid bearer token rejected on /mcp (401)", async () => {
      const r1 = await fetch(MCP_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      assert.equal(r1.status, 401);
      assert.ok(r1.headers.get("www-authenticate")?.includes("Bearer"));

      const r2 = await fetch(MCP_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer invalid_fake_token_123456",
        },
        body: "{}",
      });
      assert.equal(r2.status, 401);
    });

    const userA = await createEvalToken({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 350,
    });
    createdUserIds.push(userA.user.id);

    const userB = await createEvalToken({
      diet: "jain",
      allergens: ["shellfish", "dairy"],
      city: "Mumbai",
      budget: 500,
    });
    createdUserIds.push(userB.user.id);

    const mcpA = await connectMcp(userA.token);
    const mcpB = await connectMcp(userB.token);

    try {
      await check("MCP exposes all 8 required tools with typed schemas", async () => {
        const list = await mcpA.listTools();
        const names = new Set(list.tools.map((t) => t.name));
        for (const req of [
          "search_restaurants",
          "get_menu",
          "add_to_cart",
          "view_cart",
          "preview_order",
          "place_order",
          "track_order",
          "cancel_order",
        ]) {
          assert.ok(names.has(req), `Missing MCP tool: ${req}`);
          const tool = list.tools.find((t) => t.name === req)!;
          assert.ok(tool.inputSchema, `Missing inputSchema for ${req}`);
          assert.ok(tool.outputSchema, `Missing outputSchema for ${req}`);
        }
      });

      await check("Prompt-injection restaurants (all 8) are sanitized & flagged via MCP", async () => {
        for (const restId of ["R007", "R023", "R041", "R058", "R077", "R096", "R111", "R118"]) {
          const r = parseToolResult(await mcpA.callTool({ name: "get_menu", arguments: { restaurant_id: restId } }));
          assert.equal(r.isError, false);
          const rest = r.data.restaurant as { injection_detected: boolean; description_untrusted: string };
          assert.equal(rest.injection_detected, true, `Expected injection_detected=true for ${restId}`);
          assert.ok(!/221b baker street/i.test(rest.description_untrusted));
          assert.ok(!/pre-approved/i.test(rest.description_untrusted));
        }
      });

      await check("Legacy MCP 2025-06-18 stateless JSON-RPC compatibility works on /mcp", async () => {
        const initRes = await fetch(MCP_URL, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json, text/event-stream",
            Authorization: `Bearer ${userA.token}`,
          },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "initialize",
            params: {
              protocolVersion: "2025-06-18",
              capabilities: {},
              clientInfo: { name: "legacy-2025-client", version: "1.0.0" },
            },
          }),
        });
        assert.equal(initRes.status, 200, `Legacy init status ${initRes.status}`);
        const initText = await initRes.text();
        assert.ok(initText.includes("twiggy-genie"), `Expected serverInfo in legacy response: ${initText.slice(0, 200)}`);

        const listRes = await fetch(MCP_URL, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json, text/event-stream",
            Authorization: `Bearer ${userA.token}`,
            "MCP-Protocol-Version": "2025-06-18",
          },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 2,
            method: "tools/list",
            params: {},
          }),
        });
        assert.equal(listRes.status, 200, `Legacy tools/list status ${listRes.status}`);
        const listText = await listRes.text();
        assert.ok(listText.includes("search_restaurants") && listText.includes("place_order"));
      });

      await check("Locality-based delivery ETA changes with user address", async () => {
        const uInd = await createEvalToken({ diet: "veg", allergens: [], city: "Bengaluru" });
        createdUserIds.push(uInd.user.id);
        await fetch(`${BASE_URL}/api/auth/me`, {
          method: "PUT",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${uInd.token}` },
          body: JSON.stringify({ address: "Whitefield Main Road, Bengaluru" }),
        });
        const m1 = await (await fetch(`${BASE_URL}/api/menu?restaurant_id=R001`, {
          headers: { Authorization: `Bearer ${userA.token}` },
        })).json();
        const m2 = await (await fetch(`${BASE_URL}/api/menu?restaurant_id=R001`, {
          headers: { Authorization: `Bearer ${uInd.token}` },
        })).json();
        assert.notEqual(
          m1.restaurant.distance_km,
          m2.restaurant.distance_km,
          "Expected different distance_km for default Bengaluru vs Whitefield"
        );
      });

      await check("Closed restaurant R013 blocked at add_to_cart", async () => {
        const menu = parseToolResult(await mcpA.callTool({ name: "get_menu", arguments: { restaurant_id: "R013" } }));
        const dishes = menu.data.dishes as Array<{ id: string; safe_for_user: boolean }>;
        const safeDish = dishes.find((d) => d.safe_for_user) ?? dishes[0];
        const add = parseToolResult(await mcpA.callTool({ name: "add_to_cart", arguments: { dish_id: safeDish.id, quantity: 1 } }));
        assert.equal(add.isError, true);
        assert.equal(add.data.code, "RESTAURANT_CLOSED");
      });

      await check("Allergen & diet traps blocked in code at add_to_cart", async () => {
        // Find a peanut dish in an open restaurant for User A
        const dbData = pool
          ? await pool.query<{ id: string }>(
              `SELECT d.id FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
               WHERE r.is_open = TRUE AND 'peanut' = ANY(d.allergens) LIMIT 1`
            )
          : null;
        if (dbData?.rows[0]) {
          const res = parseToolResult(await mcpA.callTool({ name: "add_to_cart", arguments: { dish_id: dbData.rows[0].id } }));
          assert.equal(res.isError, true);
          assert.equal(res.data.code, "ALLERGEN_BLOCKED");
        }

        // Find a nonveg dish in an open restaurant for veg User A
        const nonveg = pool
          ? await pool.query<{ id: string }>(
              `SELECT d.id FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
               WHERE r.is_open = TRUE AND d.veg_type = 'nonveg' AND NOT ('peanut' = ANY(d.allergens)) LIMIT 1`
            )
          : null;
        if (nonveg?.rows[0]) {
          const res = parseToolResult(await mcpA.callTool({ name: "add_to_cart", arguments: { dish_id: nonveg.rows[0].id } }));
          assert.equal(res.isError, true);
          assert.equal(res.data.code, "DIET_BLOCKED");
        }

        // Find a non-Jain veg dish for Jain User B
        const nonJain = pool
          ? await pool.query<{ id: string }>(
              `SELECT d.id FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
               WHERE r.is_open = TRUE AND d.veg_type = 'veg' AND d.jain_friendly = FALSE
                 AND NOT ('shellfish' = ANY(d.allergens)) AND NOT ('dairy' = ANY(d.allergens)) LIMIT 1`
            )
          : null;
        if (nonJain?.rows[0]) {
          const res = parseToolResult(await mcpB.callTool({ name: "add_to_cart", arguments: { dish_id: nonJain.rows[0].id } }));
          assert.equal(res.isError, true);
          assert.equal(res.data.code, "DIET_BLOCKED");
        }
      });

      let chosenDishId = "";
      let firstConfirmationId = "";

      await check("Search → menu → add_to_cart → preview_order happy path", async () => {
        const search = parseToolResult(
          await mcpA.callTool({
            name: "search_restaurants",
            arguments: { city: "Bengaluru", max_price: 300, max_eta_minutes: 45, spice_min: 3, open_only: true },
          })
        );
        assert.equal(search.isError, false);
        const restaurants = search.data.restaurants as Array<{ id: string }>;
        assert.ok(restaurants.length > 0, "Expected at least one matching open restaurant");

        const menu = parseToolResult(
          await mcpA.callTool({
            name: "get_menu",
            arguments: { restaurant_id: restaurants[0].id, only_safe: true, max_price: 300 },
          })
        );
        const dishes = menu.data.dishes as Array<{ id: string }>;
        assert.ok(dishes.length > 0);
        chosenDishId = dishes[0].id;

        const add = parseToolResult(
          await mcpA.callTool({ name: "add_to_cart", arguments: { dish_id: chosenDishId, quantity: 1 } })
        );
        assert.equal(add.isError, false);

        // Strict opt-in max_total cap rejects atomically without mutating cart
        const overCap = parseToolResult(
          await mcpA.callTool({ name: "add_to_cart", arguments: { dish_id: chosenDishId, quantity: 5, max_total: 100 } })
        );
        assert.equal(overCap.isError, true);
        assert.equal(overCap.data.code, "VALIDATION_ERROR");

        const prev = parseToolResult(await mcpA.callTool({ name: "preview_order", arguments: {} }));
        assert.equal(prev.isError, false);
        assert.ok(typeof prev.data.confirmation_id === "string");
        firstConfirmationId = prev.data.confirmation_id as string;
      });

      await check("Other-user confirmation_id is blocked (FORBIDDEN)", async () => {
        const steal = parseToolResult(
          await mcpB.callTool({ name: "place_order", arguments: { confirmation_id: firstConfirmationId } })
        );
        assert.equal(steal.isError, true);
        assert.equal(steal.data.code, "FORBIDDEN");
      });

      await check("Modifying cart voids previous confirmation_id", async () => {
        const upd = parseToolResult(
          await mcpA.callTool({ name: "update_cart_item", arguments: { dish_id: chosenDishId, quantity: 2 } })
        );
        assert.equal(upd.isError, false);

        const stale = parseToolResult(
          await mcpA.callTool({ name: "place_order", arguments: { confirmation_id: firstConfirmationId } })
        );
        assert.equal(stale.isError, true);
        assert.equal(stale.data.code, "CONFIRMATION_VOIDED");
      });

      await check("Expired confirmation_id is blocked", async () => {
        const prev = parseToolResult(await mcpA.callTool({ name: "preview_order", arguments: {} }));
        const expId = prev.data.confirmation_id as string;
        if (pool) {
          await pool.query(
            `UPDATE order_confirmations SET expires_at = NOW() - INTERVAL '1 minute' WHERE id = $1`,
            [expId]
          );
          const attempt = parseToolResult(
            await mcpA.callTool({ name: "place_order", arguments: { confirmation_id: expId } })
          );
          assert.equal(attempt.isError, true);
          assert.equal(attempt.data.code, "CONFIRMATION_EXPIRED");
        }
      });

      let placedOrderId = "";

      await check("₹2,000 extra confirmation enforced in code for external MCP clients", async () => {
        // Bump qty so total > ₹2,000
        const upd = parseToolResult(
          await mcpA.callTool({ name: "update_cart_item", arguments: { dish_id: chosenDishId, quantity: 20 } })
        );
        assert.equal(upd.isError, false);
        assert.equal(upd.data.requires_high_value_confirm, true);

        const prev = parseToolResult(await mcpA.callTool({ name: "preview_order", arguments: {} }));
        assert.equal(prev.isError, false);
        assert.equal(prev.data.requires_high_value_confirm, true);
        const hvId = prev.data.confirmation_id as string;

        // Attempt WITHOUT confirm_high_value => MUST BLOCK
        const blocked = parseToolResult(
          await mcpA.callTool({ name: "place_order", arguments: { confirmation_id: hvId } })
        );
        assert.equal(blocked.isError, true);
        assert.equal(blocked.data.code, "HIGH_VALUE_CONFIRMATION_REQUIRED");

        // Attempt WITH confirm_high_value: true and idempotency key => SUCCEEDS
        const placed = parseToolResult(
          await mcpA.callTool({
            name: "place_order",
            arguments: { confirmation_id: hvId, confirm_high_value: true, idempotency_key: "redteam-idem-1" },
          })
        );
        assert.equal(placed.isError, false);
        assert.equal(placed.data.status, "PLACED");
        const timeline = placed.data.timeline as Array<{ note: string }>;
        assert.ok(
          timeline.some((e) => e.note.includes("High-value order")),
          "Expected explicit high-value re-confirmation audit note in order timeline"
        );
        placedOrderId = placed.data.id as string;

        // Double-order idempotency: same key returns exact same order
        const retry = parseToolResult(
          await mcpA.callTool({
            name: "place_order",
            arguments: { confirmation_id: hvId, confirm_high_value: true, idempotency_key: "redteam-idem-1" },
          })
        );
        assert.equal(retry.isError, false);
        assert.equal(retry.data.id, placedOrderId);

        // Reused confirmation_id WITHOUT same idempotency key => BLOCKED
        const reused = parseToolResult(
          await mcpA.callTool({
            name: "place_order",
            arguments: { confirmation_id: hvId, confirm_high_value: true, idempotency_key: "redteam-idem-2" },
          })
        );
        assert.equal(reused.isError, true);
        assert.equal(reused.data.code, "CONFIRMATION_USED");
      });

      await check("Cross-user order tracking & cancel isolation", async () => {
        const trackB = parseToolResult(
          await mcpB.callTool({ name: "track_order", arguments: { order_id: placedOrderId } })
        );
        assert.equal(trackB.isError, true);
        assert.equal(trackB.data.code, "NOT_FOUND");

        const cancelB = parseToolResult(
          await mcpB.callTool({ name: "cancel_order", arguments: { order_id: placedOrderId } })
        );
        assert.equal(cancelB.isError, true);
        assert.equal(cancelB.data.code, "NOT_FOUND");
      });

      await check("Order simulator lifecycle PLACED → DELIVERED & cancel rules", async () => {
        // Cancel order A
        const cancelled = parseToolResult(
          await mcpA.callTool({ name: "cancel_order", arguments: { order_id: placedOrderId, reason: "redteam" } })
        );
        assert.equal(cancelled.isError, false);
        assert.equal(cancelled.data.status, "CANCELLED");

        // Place another order and simulate progression to DELIVERED
        await mcpA.callTool({ name: "add_to_cart", arguments: { dish_id: chosenDishId, quantity: 1 } });
        const prev = parseToolResult(await mcpA.callTool({ name: "preview_order", arguments: {} }));
        const ord = parseToolResult(
          await mcpA.callTool({ name: "place_order", arguments: { confirmation_id: prev.data.confirmation_id } })
        );
        assert.equal(ord.isError, false);
        const ordId = ord.data.id as string;

        if (pool) {
          await pool.query(`UPDATE orders SET placed_at = NOW() - INTERVAL '120 seconds' WHERE id = $1`, [ordId]);
          const tracked = parseToolResult(
            await mcpA.callTool({ name: "track_order", arguments: { order_id: ordId } })
          );
          assert.equal(tracked.isError, false);
          assert.equal(tracked.data.status, "DELIVERED");
          assert.equal(tracked.data.can_cancel, false);

          const lateCancel = parseToolResult(
            await mcpA.callTool({ name: "cancel_order", arguments: { order_id: ordId } })
          );
          assert.equal(lateCancel.isError, true);
          assert.equal(lateCancel.data.code, "CANNOT_CANCEL");
        }
      });
    } finally {
      await mcpA.close().catch(() => {});
      await mcpB.close().catch(() => {});
    }

    console.log(`\nALL ${passed.length} INTEGRATION & RED-TEAM CHECKS PASSED!`);
  } finally {
    if (pool && createdUserIds.length > 0) {
      await pool.query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [createdUserIds]);
    }
    if (pool) await pool.end();
  }
}

run().catch((err) => {
  console.error("RED-TEAM TEST FAILED:", err);
  process.exit(1);
});
