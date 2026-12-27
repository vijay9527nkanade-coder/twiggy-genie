import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import type { LlmToolDefinition } from "./llm";

export interface McpSession {
  tools: LlmToolDefinition[];
  callTool: (
    name: string,
    args: Record<string, unknown>
  ) => Promise<{ text: string; structured?: unknown; isError: boolean }>;
  close: () => Promise<void>;
}

/**
 * Connects to the remote Streamable HTTP MCP server at `<baseUrl>/mcp`
 * using the exact same per-user bearer token that external MCP clients use.
 */
export async function connectToMcpServer(
  mcpUrl: string,
  bearerToken: string
): Promise<McpSession> {
  const client = new Client({
    name: "twiggy-genie-web-agent",
    version: "1.0.0",
  });

  const transport = new StreamableHTTPClientTransport(new URL(mcpUrl), {
    requestInit: {
      headers: {
        Authorization: `Bearer ${bearerToken}`,
      },
    },
  });

  await client.connect(transport);
  const listed = await client.listTools();

  const tools: LlmToolDefinition[] = listed.tools.map((t) => ({
    name: t.name,
    description: t.description ?? "",
    parameters: (t.inputSchema ?? { type: "object", properties: {} }) as Record<
      string,
      unknown
    >,
  }));

  return {
    tools,
    callTool: async (name, args) => {
      const result = await client.callTool({ name, arguments: args });
      const content = Array.isArray(result.content) ? result.content : [];
      const text = content
        .filter((c): c is { type: "text"; text: string } => c.type === "text")
        .map((c) => c.text)
        .join("\n");
      return {
        text,
        structured: result.structuredContent,
        isError: Boolean(result.isError),
      };
    },
    close: async () => {
      await client.close();
    },
  };
}
