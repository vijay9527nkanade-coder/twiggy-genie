import { extractBearerToken } from "@/lib/http";
import { verifyToken } from "@/services/auth.service";
import { mcpHandler } from "@/mcp/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function corsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get("origin") ?? "*";
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers":
      "Authorization, Content-Type, Accept, MCP-Protocol-Version, Mcp-Session-Id, Mcp-Method, Mcp-Name",
    "Access-Control-Expose-Headers": "Mcp-Session-Id, MCP-Protocol-Version",
    Vary: "Origin",
  };
}

function attachCors(response: Response, request: Request): Response {
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(corsHeaders(request))) {
    headers.set(k, v);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function handleMcpRequest(request: Request): Promise<Response> {
  const token = extractBearerToken(request);
  if (!token) {
    return attachCors(
      Response.json(
        {
          error: "Missing Authorization: Bearer <token> header.",
          code: "UNAUTHENTICATED",
        },
        {
          status: 401,
          headers: { "WWW-Authenticate": 'Bearer realm="twiggy-genie-mcp"' },
        }
      ),
      request
    );
  }

  const user = await verifyToken(token);
  if (!user) {
    return attachCors(
      Response.json(
        {
          error: "Invalid or expired bearer token.",
          code: "UNAUTHENTICATED",
        },
        {
          status: 401,
          headers: { "WWW-Authenticate": 'Bearer error="invalid_token", realm="twiggy-genie-mcp"' },
        }
      ),
      request
    );
  }

  const response = await mcpHandler.fetch(request, {
    authInfo: {
      token,
      clientId: user.id,
      scopes: ["orders"],
      extra: { user },
    },
  });

  return attachCors(response, request);
}

export async function POST(request: Request) {
  return handleMcpRequest(request);
}

export async function GET(request: Request) {
  return handleMcpRequest(request);
}

export async function DELETE(request: Request) {
  return handleMcpRequest(request);
}

export async function OPTIONS(request: Request) {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
}
