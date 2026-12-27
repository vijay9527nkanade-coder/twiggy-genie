import { detectLlmProvider } from "@/lib/llm";
import { query } from "@/lib/db";

export async function GET() {
  let dbConnected = false;
  let restaurantCount = 0;
  let dishCount = 0;
  try {
    const r = await query<{ c: string }>("SELECT COUNT(*)::text AS c FROM restaurants");
    const d = await query<{ c: string }>("SELECT COUNT(*)::text AS c FROM dishes");
    restaurantCount = Number(r.rows[0]?.c ?? 0);
    dishCount = Number(d.rows[0]?.c ?? 0);
    dbConnected = true;
  } catch {
    dbConnected = false;
  }

  const provider = detectLlmProvider();
  return Response.json({
    service: "Twiggy Genie",
    dbConnected,
    restaurantCount,
    dishCount,
    llmConfigured: Boolean(provider),
    llmProvider: provider?.provider ?? null,
    llmModel: provider?.model ?? null,
    mcpEndpoint: "/mcp",
    mcpSpec: "2026-07-28 (with 2025 stateless fallback)",
  });
}
