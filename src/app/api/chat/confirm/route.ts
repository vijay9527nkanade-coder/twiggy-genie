import { errorResponse, readJson } from "@/lib/http";
import { connectToMcpServer } from "@/lib/mcp-client";
import { AppError, type OrderView } from "@/lib/types";
import { requireUserFromRequest } from "@/services/auth.service";
import { learnPreferencesFromOrder } from "@/services/preferences.service";

/**
 * Explicit UI confirmation endpoint:
 * Always calls the SAME remote MCP `place_order` tool with the user's bearer token.
 * Respects both normal confirmation and the extra ₹2,000 high-value confirmation flag.
 */
export async function POST(request: Request) {
  try {
    const { user, token } = await requireUserFromRequest(request);
    const body = await readJson<{
      confirmation_id?: string;
      confirm_high_value?: boolean;
    }>(request);

    if (!body.confirmation_id?.trim()) {
      throw new AppError("CONFIRMATION_INVALID", "confirmation_id is required.", 400);
    }

    const mcpUrl =
      process.env.MCP_INTERNAL_URL?.trim() ||
      new URL("/mcp", request.url).toString();

    const mcp = await connectToMcpServer(mcpUrl, token);
    try {
      const result = await mcp.callTool("place_order", {
        confirmation_id: body.confirmation_id.trim(),
        confirm_high_value: body.confirm_high_value === true,
        idempotency_key: `ui_${body.confirmation_id.trim()}`,
      });

      const parsed = (result.structured ??
        JSON.parse(result.text || "{}")) as Record<string, unknown>;

      if (result.isError) {
        const code = (parsed.code as string) || "CONFLICT";
        const message = (parsed.error as string) || "Order placement failed.";
        return Response.json(
          { error: message, code, details: parsed.details },
          { status: code === "HIGH_VALUE_CONFIRMATION_REQUIRED" ? 409 : 400 }
        );
      }

      const order = parsed as unknown as OrderView;
      await learnPreferencesFromOrder(user.id, "Ordered", order.items ?? []);
      return Response.json(order, { status: 201 });
    } finally {
      await mcp.close().catch(() => {});
    }
  } catch (error) {
    return errorResponse(error);
  }
}
