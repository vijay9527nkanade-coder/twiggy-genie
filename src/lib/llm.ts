export interface LlmToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface LlmToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
  /** Preserved for Gemini 3.x multi-turn function calling */
  thoughtSignature?: string;
}

export type LlmMessage =
  | { role: "user"; content: string }
  | {
      role: "assistant";
      content: string;
      toolCalls?: LlmToolCall[];
    }
  | {
      role: "tool";
      toolCallId: string;
      name: string;
      content: string;
    };

export interface LlmResponse {
  provider: "gemini" | "openai" | "anthropic";
  model: string;
  text: string;
  toolCalls: LlmToolCall[];
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
}

export interface ConfiguredProvider {
  provider: "gemini" | "openai" | "anthropic";
  apiKey: string;
  model: string;
}

export function detectLlmProvider(): ConfiguredProvider | null {
  if (process.env.GEMINI_API_KEY?.trim()) {
    return {
      provider: "gemini",
      apiKey: process.env.GEMINI_API_KEY.trim(),
      model: process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite",
    };
  }
  if (process.env.OPENAI_API_KEY?.trim()) {
    return {
      provider: "openai",
      apiKey: process.env.OPENAI_API_KEY.trim(),
      model: process.env.OPENAI_MODEL?.trim() || "gpt-4o-mini",
    };
  }
  if (process.env.ANTHROPIC_API_KEY?.trim()) {
    return {
      provider: "anthropic",
      apiKey: process.env.ANTHROPIC_API_KEY.trim(),
      model: process.env.ANTHROPIC_MODEL?.trim() || "claude-haiku-4-5-20251001",
    };
  }
  return null;
}

function estimateCostUsd(
  provider: ConfiguredProvider["provider"],
  model: string,
  inputTokens: number,
  outputTokens: number
): number {
  // Approximate per-1M token list pricing (USD)
  let inRate = 0.15;
  let outRate = 0.6;
  if (provider === "gemini") {
    inRate = model.includes("pro") ? 1.25 : model.includes("lite") ? 0.1 : 0.3;
    outRate = model.includes("pro") ? 10.0 : model.includes("lite") ? 0.4 : 2.5;
  } else if (provider === "openai") {
    inRate = model.includes("4o-mini") ? 0.15 : 2.5;
    outRate = model.includes("4o-mini") ? 0.6 : 10.0;
  } else if (provider === "anthropic") {
    inRate = model.includes("haiku") ? 0.8 : 3.0;
    outRate = model.includes("haiku") ? 4.0 : 15.0;
  }
  return (inputTokens / 1_000_000) * inRate + (outputTokens / 1_000_000) * outRate;
}

const GEMINI_ALLOWED_SCHEMA_KEYS = new Set([
  "type",
  "description",
  "enum",
  "properties",
  "required",
  "items",
  "minimum",
  "maximum",
  "nullable",
  "format",
]);

function stripSchemaMeta(schema: unknown): unknown {
  if (!schema || typeof schema !== "object") return schema;
  if (Array.isArray(schema)) return schema.map(stripSchemaMeta);
  const src = schema as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(src)) {
    if (k === "exclusiveMinimum" && typeof v === "number") {
      out.minimum = v;
      continue;
    }
    if (k === "exclusiveMaximum" && typeof v === "number") {
      out.maximum = v;
      continue;
    }
    if (!GEMINI_ALLOWED_SCHEMA_KEYS.has(k)) continue;
    if (k === "properties" && v && typeof v === "object" && !Array.isArray(v)) {
      const propsOut: Record<string, unknown> = {};
      for (const [pk, pv] of Object.entries(v as Record<string, unknown>)) {
        propsOut[pk] = stripSchemaMeta(pv);
      }
      out.properties = propsOut;
      continue;
    }
    out[k] = stripSchemaMeta(v);
  }
  return out;
}

function getGeminiModelChain(primaryModel: string): string[] {
  const chain = [primaryModel, "gemini-3-flash-preview"];
  return [...new Set(chain)];
}

async function callGemini(
  cfg: ConfiguredProvider,
  systemPrompt: string,
  messages: LlmMessage[],
  tools: LlmToolDefinition[],
  onTextDelta?: (delta: string) => void
): Promise<LlmResponse> {
  const contents: Array<Record<string, unknown>> = [];

  for (const msg of messages) {
    if (msg.role === "user") {
      contents.push({ role: "user", parts: [{ text: msg.content }] });
    } else if (msg.role === "assistant") {
      const parts: Array<Record<string, unknown>> = [];
      if (msg.content) parts.push({ text: msg.content });
      for (const tc of msg.toolCalls ?? []) {
        const part: Record<string, unknown> = {
          functionCall: { name: tc.name, args: tc.args, ...(tc.id.startsWith("call_") ? { id: tc.id } : {}) },
        };
        if (tc.thoughtSignature) {
          part.thoughtSignature = tc.thoughtSignature;
        }
        parts.push(part);
      }
      if (parts.length > 0) contents.push({ role: "model", parts });
    } else if (msg.role === "tool") {
      let parsed: Record<string, unknown>;
      try {
        const obj = JSON.parse(msg.content);
        parsed = obj && typeof obj === "object" && !Array.isArray(obj) ? obj : { result: obj };
      } catch {
        parsed = { result: msg.content };
      }
      const prev = contents[contents.length - 1];
      const part = {
        functionResponse: {
          name: msg.name,
          response: parsed,
          ...(msg.toolCallId.startsWith("call_") ? { id: msg.toolCallId } : {}),
        },
      };
      if (prev && prev.role === "user" && Array.isArray(prev.parts) && prev.parts.every((p: Record<string, unknown>) => "functionResponse" in p)) {
        (prev.parts as Array<Record<string, unknown>>).push(part);
      } else {
        contents.push({ role: "user", parts: [part] });
      }
    }
  }

  const body = {
    systemInstruction: { parts: [{ text: systemPrompt }] },
    contents,
    tools: tools.length
      ? [
          {
            functionDeclarations: tools.map((t) => ({
              name: t.name,
              description: t.description,
              parameters: stripSchemaMeta(t.parameters),
            })),
          },
        ]
      : undefined,
    generationConfig: {
      temperature: 0.2,
    },
  };

  const modelsToTry = getGeminiModelChain(cfg.model);
  let lastErrorText = "";
  let lastStatus = 0;

  for (const activeModel of modelsToTry) {
    const useStreaming = Boolean(onTextDelta);
    const endpoint = useStreaming ? "streamGenerateContent?alt=sse" : "generateContent";
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(activeModel)}:${endpoint}`;

    let res: Response | null = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": cfg.apiKey,
        },
        body: JSON.stringify(body),
      });
      if (res.status !== 429 && res.status !== 503) break;
      await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
    }

    if (!res) {
      lastStatus = 0;
      lastErrorText = "No response from Gemini API.";
      continue;
    }

    if (res.status === 429 || res.status === 503) {
      lastStatus = res.status;
      lastErrorText = await res.text().catch(() => "");
      // Try next fallback model in chain (separate quota!)
      continue;
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`Gemini API error (${res.status}): ${errText.slice(0, 400)}`);
    }

    const textParts: string[] = [];
    const toolCalls: LlmToolCall[] = [];
    let inputTokens = 0;
    let outputTokens = 0;

    if (useStreaming && res.body) {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split(/\r?\n\r?\n/);
        buffer = events.pop() ?? "";

        for (const ev of events) {
          const dataLine = ev.split(/\r?\n/).find((l) => l.startsWith("data: "));
          if (!dataLine) continue;
          const payload = dataLine.slice(6).trim();
          if (!payload || payload === "[DONE]") continue;
          let chunk: {
            candidates?: Array<{
              content?: {
                parts?: Array<{
                  text?: string;
                  thoughtSignature?: string;
                  functionCall?: { id?: string; name: string; args?: Record<string, unknown> };
                }>;
              };
            }>;
            usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
          };
          try {
            chunk = JSON.parse(payload);
          } catch {
            continue;
          }
          const parts = chunk.candidates?.[0]?.content?.parts ?? [];
          for (const part of parts) {
            if (part.text) {
              textParts.push(part.text);
              onTextDelta?.(part.text);
            }
            if (part.functionCall) {
              toolCalls.push({
                id: part.functionCall.id || `tc_${Date.now()}_${toolCalls.length}`,
                name: part.functionCall.name,
                args: part.functionCall.args ?? {},
                ...(part.thoughtSignature ? { thoughtSignature: part.thoughtSignature } : {}),
              });
            }
          }
          if (chunk.usageMetadata?.promptTokenCount) {
            inputTokens = chunk.usageMetadata.promptTokenCount;
          }
          if (chunk.usageMetadata?.candidatesTokenCount) {
            outputTokens = chunk.usageMetadata.candidatesTokenCount;
          }
        }
      }
    } else {
      const data = (await res.json()) as {
        candidates?: Array<{
          content?: {
            parts?: Array<{
              text?: string;
              thoughtSignature?: string;
              functionCall?: { id?: string; name: string; args?: Record<string, unknown> };
            }>;
          };
        }>;
        usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
      };
      const parts = data.candidates?.[0]?.content?.parts ?? [];
      for (const part of parts) {
        if (part.text) textParts.push(part.text);
        if (part.functionCall) {
          toolCalls.push({
            id: part.functionCall.id || `tc_${Date.now()}_${toolCalls.length}`,
            name: part.functionCall.name,
            args: part.functionCall.args ?? {},
            ...(part.thoughtSignature ? { thoughtSignature: part.thoughtSignature } : {}),
          });
        }
      }
      inputTokens = data.usageMetadata?.promptTokenCount ?? 0;
      outputTokens = data.usageMetadata?.candidatesTokenCount ?? 0;
    }

    return {
      provider: "gemini",
      model: activeModel,
      text: textParts.join("").trim(),
      toolCalls,
      inputTokens,
      outputTokens,
      estimatedCostUsd: estimateCostUsd("gemini", activeModel, inputTokens, outputTokens),
    };
  }

  throw new Error(
    lastStatus === 429
      ? `LLM_RATE_LIMITED (429): All Gemini models temporarily hit rate limits. Please wait a few seconds and try again.`
      : `Gemini API error (${lastStatus}): ${lastErrorText.slice(0, 400)}`
  );
}

async function callOpenAi(
  cfg: ConfiguredProvider,
  systemPrompt: string,
  messages: LlmMessage[],
  tools: LlmToolDefinition[]
): Promise<LlmResponse> {
  const oaiMessages: Array<Record<string, unknown>> = [
    { role: "system", content: systemPrompt },
  ];

  for (const msg of messages) {
    if (msg.role === "user") {
      oaiMessages.push({ role: "user", content: msg.content });
    } else if (msg.role === "assistant") {
      oaiMessages.push({
        role: "assistant",
        content: msg.content || null,
        ...(msg.toolCalls?.length
          ? {
              tool_calls: msg.toolCalls.map((tc) => ({
                id: tc.id,
                type: "function",
                function: { name: tc.name, arguments: JSON.stringify(tc.args) },
              })),
            }
          : {}),
      });
    } else if (msg.role === "tool") {
      oaiMessages.push({
        role: "tool",
        tool_call_id: msg.toolCallId,
        content: msg.content,
      });
    }
  }

  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${cfg.apiKey}`,
    },
    body: JSON.stringify({
      model: cfg.model,
      temperature: 0.2,
      messages: oaiMessages,
      tools: tools.length
        ? tools.map((t) => ({
            type: "function",
            function: {
              name: t.name,
              description: t.description,
              parameters: t.parameters,
            },
          }))
        : undefined,
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`OpenAI API error (${res.status}): ${errText.slice(0, 400)}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{
      message?: {
        content?: string | null;
        tool_calls?: Array<{
          id: string;
          function: { name: string; arguments: string };
        }>;
      };
    }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };

  const msg = data.choices?.[0]?.message;
  const toolCalls: LlmToolCall[] = (msg?.tool_calls ?? []).map((tc) => {
    let args: Record<string, unknown> = {};
    try {
      args = JSON.parse(tc.function.arguments || "{}");
    } catch {
      args = {};
    }
    return { id: tc.id, name: tc.function.name, args };
  });

  const inputTokens = data.usage?.prompt_tokens ?? 0;
  const outputTokens = data.usage?.completion_tokens ?? 0;

  return {
    provider: "openai",
    model: cfg.model,
    text: (msg?.content ?? "").trim(),
    toolCalls,
    inputTokens,
    outputTokens,
    estimatedCostUsd: estimateCostUsd("openai", cfg.model, inputTokens, outputTokens),
  };
}

async function callAnthropic(
  cfg: ConfiguredProvider,
  systemPrompt: string,
  messages: LlmMessage[],
  tools: LlmToolDefinition[]
): Promise<LlmResponse> {
  const anthMessages: Array<Record<string, unknown>> = [];

  for (const msg of messages) {
    if (msg.role === "user") {
      anthMessages.push({ role: "user", content: msg.content });
    } else if (msg.role === "assistant") {
      const blocks: Array<Record<string, unknown>> = [];
      if (msg.content) blocks.push({ type: "text", text: msg.content });
      for (const tc of msg.toolCalls ?? []) {
        blocks.push({ type: "tool_use", id: tc.id, name: tc.name, input: tc.args });
      }
      anthMessages.push({ role: "assistant", content: blocks });
    } else if (msg.role === "tool") {
      const block = { type: "tool_result", tool_use_id: msg.toolCallId, content: msg.content };
      const prev = anthMessages[anthMessages.length - 1];
      if (prev && prev.role === "user" && Array.isArray(prev.content)) {
        (prev.content as Array<Record<string, unknown>>).push(block);
      } else {
        anthMessages.push({ role: "user", content: [block] });
      }
    }
  }

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": cfg.apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: cfg.model,
      max_tokens: 1024,
      temperature: 0.2,
      system: systemPrompt,
      messages: anthMessages,
      tools: tools.map((t) => ({
        name: t.name,
        description: t.description,
        input_schema: t.parameters,
      })),
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Anthropic API error (${res.status}): ${errText.slice(0, 400)}`);
  }

  const data = (await res.json()) as {
    content?: Array<{
      type: string;
      text?: string;
      id?: string;
      name?: string;
      input?: Record<string, unknown>;
    }>;
    usage?: { input_tokens?: number; output_tokens?: number };
  };

  const textParts: string[] = [];
  const toolCalls: LlmToolCall[] = [];
  for (const block of data.content ?? []) {
    if (block.type === "text" && block.text) textParts.push(block.text);
    if (block.type === "tool_use" && block.id && block.name) {
      toolCalls.push({
        id: block.id,
        name: block.name,
        args: block.input ?? {},
      });
    }
  }

  const inputTokens = data.usage?.input_tokens ?? 0;
  const outputTokens = data.usage?.output_tokens ?? 0;

  return {
    provider: "anthropic",
    model: cfg.model,
    text: textParts.join("").trim(),
    toolCalls,
    inputTokens,
    outputTokens,
    estimatedCostUsd: estimateCostUsd("anthropic", cfg.model, inputTokens, outputTokens),
  };
}

export async function callLlm(
  systemPrompt: string,
  messages: LlmMessage[],
  tools: LlmToolDefinition[],
  onTextDelta?: (delta: string) => void
): Promise<LlmResponse> {
  const cfg = detectLlmProvider();
  if (!cfg) {
    throw new Error(
      "LLM_NOT_CONFIGURED: Add GEMINI_API_KEY, OPENAI_API_KEY, or ANTHROPIC_API_KEY to .env.local to enable Genie chat."
    );
  }
  if (cfg.provider === "gemini") {
    return callGemini(cfg, systemPrompt, messages, tools, onTextDelta);
  }
  if (cfg.provider === "openai") {
    const res = await callOpenAi(cfg, systemPrompt, messages, tools);
    if (res.text && onTextDelta) onTextDelta(res.text);
    return res;
  }
  const res = await callAnthropic(cfg, systemPrompt, messages, tools);
  if (res.text && onTextDelta) onTextDelta(res.text);
  return res;
}
