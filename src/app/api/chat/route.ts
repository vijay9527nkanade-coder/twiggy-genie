import { errorResponse, readJson } from "@/lib/http";
import { AppError } from "@/lib/types";
import { runAgentTurn } from "@/services/agent.service";
import { requireUserFromRequest } from "@/services/auth.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const { user, token } = await requireUserFromRequest(request);
    const body = await readJson<{ message?: string; sessionId?: string | null }>(request);
    const userMessage = body.message?.trim();

    if (!userMessage) {
      throw new AppError("VALIDATION_ERROR", "message is required.", 400);
    }

    const origin =
      process.env.MCP_INTERNAL_URL?.trim() ||
      new URL("/mcp", request.url).toString();

    const encoder = new TextEncoder();

    const stream = new ReadableStream({
      async start(controller) {
        const send = (event: { type: string; [key: string]: unknown }) => {
          const payload = `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
          controller.enqueue(encoder.encode(payload));
        };

        try {
          await runAgentTurn({
            user,
            bearerToken: token,
            mcpUrl: origin,
            sessionId: body.sessionId,
            userMessage,
            emit: (ev) => send(ev as unknown as { type: string; [key: string]: unknown }),
          });
        } catch (err) {
          send({
            type: "error",
            code: "AGENT_ERROR",
            message: err instanceof Error ? err.message : "Unexpected chat error",
          });
        } finally {
          controller.close();
        }
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
