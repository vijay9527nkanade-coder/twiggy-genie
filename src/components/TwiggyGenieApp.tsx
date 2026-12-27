"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Compass,
  LogOut,
  Minus,
  Package,
  Plus,
  Send,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Trash2,
  Wrench,
  XCircle,
} from "lucide-react";
import type {
  CartView,
  OrderPreview,
  OrderView,
  ToolTraceEntry,
  UserProfile,
} from "@/lib/types";
import { AuthModal } from "./AuthModal";
import { CatalogBrowser } from "./CatalogBrowser";
import { OrderTracker } from "./OrderTracker";
import { ProfileModal } from "./ProfileModal";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  toolCalls?: ToolTraceEntry[];
  usage?: {
    provider?: string;
    model?: string;
    inputTokens: number;
    outputTokens: number;
    estimatedCostUsd: number;
    latencyMs: number;
  };
}

interface SystemStatus {
  dbConnected: boolean;
  restaurantCount: number;
  dishCount: number;
  llmConfigured: boolean;
  llmProvider: string | null;
  llmModel: string | null;
}

const STARTER_PROMPTS = [
  "Order something spicy under ₹300 in 30 minutes, no peanuts",
  "Get me a light Jain lunch",
  "Thoda spicy Chinese under 350 dikhao",
  "Order 10 paneer biryanis for the office",
];

function ToolCallBadge({ entry }: { entry: ToolTraceEntry }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-xl border border-[#e7e2da] bg-[#faf8f5] overflow-hidden text-xs">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full px-3 py-1.5 flex items-center justify-between gap-2 hover:bg-[#f3efe9] transition cursor-pointer"
      >
        <span className="flex items-center gap-1.5 font-mono text-[11px] font-semibold text-[#44403c]">
          {open ? (
            <ChevronDown className="w-3.5 h-3.5" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5" />
          )}
          <Wrench className="w-3 h-3 text-[#e85d04]" />
          {entry.name}
        </span>
        <span className="flex items-center gap-1.5 text-[10px] font-mono">
          {entry.isError ? (
            <span className="inline-flex items-center gap-0.5 text-red-600 font-bold">
              <XCircle className="w-3 h-3" /> blocked/err
            </span>
          ) : (
            <span className="inline-flex items-center gap-0.5 text-emerald-700 font-bold">
              <CheckCircle2 className="w-3 h-3" /> ok
            </span>
          )}
          <span className="text-[#a8a29e]">{entry.durationMs}ms</span>
        </span>
      </button>
      {open && (
        <div className="border-t border-[#e7e2da] bg-white p-2.5 space-y-1.5 font-mono text-[10px] overflow-x-auto">
          <div>
            <span className="font-bold text-[#78716c]">ARGS:</span>{" "}
            <span className="text-[#1c1917]">{JSON.stringify(entry.args)}</span>
          </div>
          <div>
            <span className="font-bold text-[#78716c]">RESULT:</span>{" "}
            <span className={entry.isError ? "text-red-700" : "text-emerald-800"}>
              {JSON.stringify(entry.result).slice(0, 600)}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

export function TwiggyGenieApp() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [tab, setTab] = useState<"chat" | "explore" | "orders">("chat");
  const [profileOpen, setProfileOpen] = useState(false);

  const [cart, setCart] = useState<CartView | null>(null);
  const [orders, setOrders] = useState<OrderView[]>([]);
  const [preview, setPreview] = useState<OrderPreview | null>(null);
  const [highValueStepConfirmed, setHighValueStepConfirmed] = useState(false);
  const [toast, setToast] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const [sessionId, setSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [streamStatus, setStreamStatus] = useState("");
  const [liveTools, setLiveTools] = useState<ToolTraceEntry[]>([]);
  const [placingOrder, setPlacingOrder] = useState(false);

  const msgCounterRef = useRef(0);
  const bottomRef = useRef<HTMLDivElement>(null);

  const showToast = useCallback((kind: "ok" | "err", text: string) => {
    setToast({ kind, text });
    setTimeout(() => setToast(null), 4000);
  }, []);

  const refreshCart = useCallback(async () => {
    const res = await fetch("/api/cart");
    if (res.ok) setCart(await res.json());
  }, []);

  const refreshOrders = useCallback(async () => {
    const res = await fetch("/api/orders");
    if (res.ok) {
      const data = await res.json();
      setOrders(data.orders ?? []);
    }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const [stRes, meRes] = await Promise.all([
          fetch("/api/status"),
          fetch("/api/auth/me"),
        ]);
        if (stRes.ok) setStatus(await stRes.json());
        if (meRes.ok) {
          const data = await meRes.json();
          setUser(data.user);
        }
      } finally {
        setAuthChecked(true);
      }
    })();
  }, []);

  useEffect(() => {
    if (!user) return;
    let active = true;
    Promise.all([fetch("/api/cart"), fetch("/api/orders")]).then(
      async ([cRes, oRes]) => {
        if (!active) return;
        if (cRes.ok) setCart(await cRes.json());
        if (oRes.ok) {
          const data = await oRes.json();
          setOrders(data.orders ?? []);
        }
      }
    );
    return () => {
      active = false;
    };
  }, [user]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, liveTools, streaming, preview]);

  const handleAddToCart = async (dishId: string, replaceCart = false) => {
    const res = await fetch("/api/cart/items", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dish_id: dishId, quantity: 1, replace_cart: replaceCart }),
    });
    const data = await res.json();
    if (!res.ok) {
      if (data.code === "MIXED_RESTAURANT_CART") {
        const okReplace = window.confirm(
          "Your cart has items from another restaurant. Replace cart with this dish?"
        );
        if (okReplace) {
          await handleAddToCart(dishId, true);
        }
        return;
      }
      showToast("err", data.error || "Could not add item.");
      return;
    }
    setCart(data);
    setPreview(null);
    setHighValueStepConfirmed(false);
    showToast("ok", "Added to cart");
  };

  const handleUpdateQty = async (dishId: string, quantity: number) => {
    const res = await fetch("/api/cart/items", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dish_id: dishId, quantity }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast("err", data.error || "Failed to update quantity.");
      return;
    }
    setCart(data);
    setPreview(null);
    setHighValueStepConfirmed(false);
  };

  const handleClearCart = async () => {
    const res = await fetch("/api/cart", { method: "DELETE" });
    if (res.ok) {
      setCart(await res.json());
      setPreview(null);
      setHighValueStepConfirmed(false);
    }
  };

  const handlePreviewOrder = async () => {
    const res = await fetch("/api/orders/preview", { method: "POST" });
    const data = await res.json();
    if (!res.ok) {
      showToast("err", data.error || "Preview failed.");
      return;
    }
    setPreview(data);
    setHighValueStepConfirmed(false);
    showToast("ok", "Order preview ready — review & confirm below.");
  };

  const handleConfirmPreview = async (confirmHighValue: boolean) => {
    if (!preview) return;
    if (preview.requires_high_value_confirm && !confirmHighValue) {
      setHighValueStepConfirmed(true);
      return;
    }
    setPlacingOrder(true);
    try {
      const res = await fetch("/api/chat/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          confirmation_id: preview.confirmation_id,
          confirm_high_value: confirmHighValue,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("err", data.error || "Failed to place order.");
        return;
      }
      setPreview(null);
      setHighValueStepConfirmed(false);
      await Promise.all([refreshCart(), refreshOrders()]);
      showToast("ok", `Order ${data.order_number} placed!`);
      setTab("orders");
    } finally {
      setPlacingOrder(false);
    }
  };

  const handleCancelOrder = async (orderId: string) => {
    const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/cancel`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason: "Cancelled by user from UI" }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast("err", data.error || "Could not cancel order.");
      return;
    }
    showToast("ok", `Order ${data.order_number} cancelled.`);
    await refreshOrders();
  };

  const handleSendMessage = async (textOverride?: string) => {
    const message = (textOverride ?? input).trim();
    if (!message || streaming) return;

    setInput("");
    setTab("chat");
    setStreaming(true);
    setStreamStatus("Starting...");
    setLiveTools([]);

    msgCounterRef.current += 1;
    const seq = msgCounterRef.current;
    const userMsg: ChatMessage = {
      id: `u_${seq}`,
      role: "user",
      content: message,
    };
    const assistantId = `a_${seq}`;
    setMessages((prev) => [...prev, userMsg, { id: assistantId, role: "assistant", content: "" }]);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, sessionId }),
      });

      if (!res.ok || !res.body) {
        const errData = await res.json().catch(() => ({ error: "Chat request failed." }));
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? { ...m, content: `Error: ${errData.error || "Failed to respond."}` }
              : m
          )
        );
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const chunks = buffer.split("\n\n");
        buffer = chunks.pop() ?? "";

        for (const chunk of chunks) {
          const dataLine = chunk.split("\n").find((l) => l.startsWith("data: "));
          if (!dataLine) continue;
          const ev = JSON.parse(dataLine.slice(6));

          if (ev.type === "session") setSessionId(ev.sessionId);
          if (ev.type === "status") setStreamStatus(ev.text);
          if (ev.type === "tool_start") {
            setLiveTools((prev) => [
              ...prev,
              { id: ev.id, name: ev.name, args: ev.args, durationMs: 0 },
            ]);
          }
          if (ev.type === "tool_end") {
            setLiveTools((prev) =>
              prev.map((t) => (t.id === ev.id ? { ...ev } : t))
            );
          }
          if (ev.type === "delta") {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, content: m.content + ev.text } : m
              )
            );
          }
          if (ev.type === "cart") setCart(ev.cart);
          if (ev.type === "preview") {
            setPreview(ev.preview);
            setHighValueStepConfirmed(false);
          }
          if (ev.type === "order") {
            setPreview(null);
            setHighValueStepConfirmed(false);
            refreshCart();
            refreshOrders();
          }
          if (ev.type === "done") {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      content: ev.message,
                      toolCalls: ev.toolCalls,
                      usage: ev.usage,
                    }
                  : m
              )
            );
            setLiveTools([]);
          }
          if (ev.type === "error") {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, content: `⚠️ ${ev.message}` } : m
              )
            );
          }
        }
      }
    } catch {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId ? { ...m, content: "Network error during chat." } : m
        )
      );
    } finally {
      setStreaming(false);
      setStreamStatus("");
    }
  };

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    setUser(null);
    setCart(null);
    setOrders([]);
    setPreview(null);
    setMessages([]);
    setSessionId(null);
  };

  if (!authChecked) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#faf8f5] text-[#57534e] text-sm">
        Loading Twiggy Genie...
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-[#faf8f5] via-[#fff4e8] to-[#f6ede3]">
        <AuthModal
          open
          onSuccess={(u) => {
            setUser(u);
          }}
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#faf8f5] text-[#1c1917]">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 h-14 border-b border-[#e7e2da] bg-white/95 backdrop-blur-xs px-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5 font-extrabold tracking-tight text-base text-[#1c1917]">
            <span className="w-7 h-7 rounded-xl bg-gradient-to-br from-[#e85d04] to-[#f48c06] text-white flex items-center justify-center shadow-xs">
              <Sparkles className="w-4 h-4" />
            </span>
            Twiggy Genie
          </div>

          <nav className="hidden sm:flex items-center gap-1 ml-2 bg-[#f3efe9] rounded-xl p-1">
            {[
              { id: "chat", label: "Genie Chat", icon: Bot },
              { id: "explore", label: "Explore", icon: Compass },
              { id: "orders", label: `Orders (${orders.length})`, icon: Package },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id as "chat" | "explore" | "orders")}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                    tab === item.id
                      ? "bg-white text-[#1c1917] shadow-xs"
                      : "text-[#6b6257] hover:text-[#1c1917]"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-2">
          <div className="hidden md:flex items-center gap-1.5 text-[11px] font-semibold">
            <span className="rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 px-2.5 py-0.5 capitalize">
              {user.diet}
            </span>
            <span className="rounded-full bg-[#f3efe9] text-[#57534e] px-2.5 py-0.5">
              {user.city}
            </span>
            {user.allergens.length > 0 && (
              <span className="rounded-full bg-red-50 border border-red-200 text-red-700 px-2.5 py-0.5">
                No {user.allergens.join(", ")}
              </span>
            )}
          </div>

          <button
            onClick={() => setProfileOpen(true)}
            className="inline-flex items-center gap-1 rounded-xl border border-[#e7e2da] bg-white hover:bg-[#faf8f5] px-2.5 py-1.5 text-xs font-semibold cursor-pointer"
            title="Profile & MCP Token"
          >
            <Settings className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Profile / MCP</span>
          </button>

          <button
            onClick={handleLogout}
            className="rounded-xl border border-[#e7e2da] bg-white hover:bg-red-50 hover:text-red-700 hover:border-red-200 p-1.5 transition cursor-pointer"
            title="Log out"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Mobile Nav */}
      <div className="flex sm:hidden border-b border-[#e7e2da] bg-white px-2 py-1.5 gap-1">
        {[
          { id: "chat", label: "Genie", icon: Bot },
          { id: "explore", label: "Explore", icon: Compass },
          { id: "orders", label: `Orders (${orders.length})`, icon: Package },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              onClick={() => setTab(item.id as "chat" | "explore" | "orders")}
              className={`flex-1 inline-flex items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-semibold ${
                tab === item.id ? "bg-[#fff1e6] text-[#c2410c]" : "text-[#6b6257]"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* Main Layout */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Center Content */}
        <main className="flex-1 overflow-y-auto">
          {tab === "explore" && (
            <CatalogBrowser city={user.city} onAddToCart={handleAddToCart} />
          )}

          {tab === "orders" && (
            <OrderTracker
              orders={orders}
              onRefresh={refreshOrders}
              onCancel={handleCancelOrder}
            />
          )}

          {tab === "chat" && (
            <div className="h-full flex flex-col max-w-3xl mx-auto px-4 py-4">
              {status && !status.llmConfigured && (
                <div className="mb-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                  <div>
                    <p className="font-bold">LLM API key not set yet</p>
                    <p className="mt-0.5">
                      Add <code className="font-mono">GEMINI_API_KEY</code>,{" "}
                      <code className="font-mono">OPENAI_API_KEY</code>, or{" "}
                      <code className="font-mono">ANTHROPIC_API_KEY</code> to{" "}
                      <code className="font-mono">.env.local</code> to enable Genie chat.
                      The <strong>Explore</strong> catalog, <strong>Cart</strong>,{" "}
                      <strong>Guardrails</strong>, <strong>Orders</strong>, and{" "}
                      <code className="font-mono">/mcp</code> server are all live right now.
                    </p>
                  </div>
                </div>
              )}

              <div className="flex-1 overflow-y-auto space-y-4 pb-4">
                {messages.length === 0 && (
                  <div className="py-10 text-center space-y-5">
                    <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-gradient-to-br from-[#e85d04] to-[#f48c06] text-white shadow-lg">
                      <Sparkles className="w-7 h-7" />
                    </div>
                    <div className="space-y-1">
                      <h1 className="text-2xl font-extrabold tracking-tight text-[#1c1917]">
                        What are you craving, {user.name.split(" ")[0]}?
                      </h1>
                      <p className="text-sm text-[#6b6257] max-w-md mx-auto">
                        Ask in English or Hinglish. Genie uses the same{" "}
                        <code className="font-mono text-xs bg-[#f3efe9] px-1.5 py-0.5 rounded">
                          /mcp
                        </code>{" "}
                        tools with hard-coded allergen, diet, and ₹2,000 confirmation checks.
                      </p>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-w-xl mx-auto">
                      {STARTER_PROMPTS.map((p) => (
                        <button
                          key={p}
                          onClick={() => handleSendMessage(p)}
                          className="text-left rounded-2xl border border-[#e7e2da] bg-white hover:border-[#e85d04] hover:bg-[#fff9f5] px-4 py-3 text-xs font-medium text-[#44403c] transition cursor-pointer"
                        >
                          “{p}”
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex flex-col gap-1.5 ${
                      msg.role === "user" ? "items-end" : "items-start"
                    }`}
                  >
                    {msg.toolCalls && msg.toolCalls.length > 0 && (
                      <div className="w-full max-w-[90%] space-y-1">
                        {msg.toolCalls.map((tc) => (
                          <ToolCallBadge key={tc.id} entry={tc} />
                        ))}
                      </div>
                    )}

                    <div
                      className={`max-w-[90%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                        msg.role === "user"
                          ? "bg-[#1c1917] text-white"
                          : "bg-white border border-[#e7e2da] text-[#1c1917] shadow-xs"
                      }`}
                    >
                      {msg.content || (streaming ? "..." : "")}
                    </div>

                    {msg.usage && (
                      <span className="text-[10px] font-mono text-[#a8a29e] px-1">
                        {msg.usage.model} · {msg.usage.latencyMs}ms · $
                        {msg.usage.estimatedCostUsd.toFixed(5)}
                      </span>
                    )}
                  </div>
                ))}

                {streaming && (liveTools.length > 0 || streamStatus) && (
                  <div className="space-y-1.5 max-w-[90%]">
                    {liveTools.map((tc) => (
                      <ToolCallBadge key={tc.id} entry={tc} />
                    ))}
                    {streamStatus && (
                      <div className="text-xs text-[#78716c] animate-pulse px-1">
                        {streamStatus}
                      </div>
                    )}
                  </div>
                )}

                <div ref={bottomRef} />
              </div>

              {/* Composer */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSendMessage();
                }}
                className="sticky bottom-0 pt-2 bg-[#faf8f5]"
              >
                <div className="flex items-center gap-2 rounded-2xl bg-white border border-[#e7e2da] focus-within:border-[#e85d04] focus-within:ring-2 focus-within:ring-orange-100 p-2 shadow-sm">
                  <input
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    disabled={streaming}
                    placeholder="Ask Genie: e.g. spicy veg dinner under 300 in 30 mins..."
                    className="flex-1 bg-transparent px-2 py-1.5 text-sm focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={streaming || !input.trim()}
                    className="rounded-xl bg-[#e85d04] hover:bg-[#dc2f02] disabled:opacity-40 text-white p-2.5 transition cursor-pointer"
                    aria-label="Send message"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </div>
              </form>
            </div>
          )}
        </main>

        {/* Right Live Cart & Preview Panel */}
        <aside className="hidden lg:flex w-80 xl:w-96 border-l border-[#e7e2da] bg-white flex-col">
          <div className="px-4 py-3.5 border-b border-[#e7e2da] flex items-center justify-between">
            <div className="flex items-center gap-2 font-bold text-sm">
              <ShoppingBag className="w-4 h-4 text-[#e85d04]" />
              Live Cart
              {cart && cart.item_count > 0 && (
                <span className="rounded-full bg-[#fff1e6] text-[#c2410c] px-2 py-0.5 text-[11px]">
                  {cart.item_count}
                </span>
              )}
            </div>
            {cart && cart.items.length > 0 && (
              <button
                onClick={handleClearCart}
                className="text-xs text-[#78716c] hover:text-red-600 inline-flex items-center gap-1 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" /> Clear
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {!cart || cart.items.length === 0 ? (
              <div className="py-12 text-center text-xs text-[#78716c] space-y-2">
                <ShoppingBag className="w-10 h-10 text-[#e7e2da] mx-auto" />
                <p className="font-semibold text-[#57534e]">Your cart is empty</p>
                <p>Ask Genie or explore menus to add safe dishes.</p>
              </div>
            ) : (
              <>
                {cart.restaurant && (
                  <div className="rounded-xl bg-[#faf8f5] border border-[#e7e2da] p-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-bold text-xs text-[#1c1917]">
                        {cart.restaurant.name}
                      </p>
                      <span className="text-[11px] font-semibold text-[#57534e]">
                        {cart.eta_minutes} min
                      </span>
                    </div>
                    <p className="text-[11px] text-[#78716c]">
                      {cart.restaurant.cuisine} · {cart.restaurant.distance_km} km
                    </p>
                  </div>
                )}

                {!cart.safety_ok && (
                  <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700 space-y-1">
                    <p className="font-bold">Safety check warning</p>
                    {cart.safety_issues.map((issue, idx) => (
                      <p key={idx}>{issue}</p>
                    ))}
                  </div>
                )}

                <div className="space-y-2.5">
                  {cart.items.map((item) => (
                    <div
                      key={item.dish_id}
                      className="flex items-start justify-between gap-2 border-b border-[#f3efe9] pb-2.5"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <p className="text-xs font-semibold text-[#1c1917] truncate">
                          {item.name}
                        </p>
                        <p className="text-[11px] text-[#78716c]">
                          ₹{item.unit_price} each · {item.veg_type}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          onClick={() => handleUpdateQty(item.dish_id, item.quantity - 1)}
                          className="w-6 h-6 rounded-lg border border-[#e7e2da] flex items-center justify-center hover:bg-[#f3efe9] cursor-pointer"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="text-xs font-bold w-4 text-center">
                          {item.quantity}
                        </span>
                        <button
                          onClick={() => handleUpdateQty(item.dish_id, item.quantity + 1)}
                          className="w-6 h-6 rounded-lg border border-[#e7e2da] flex items-center justify-center hover:bg-[#f3efe9] cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="rounded-xl bg-[#faf8f5] border border-[#e7e2da] p-3 space-y-1.5 text-xs">
                  <div className="flex justify-between text-[#57534e]">
                    <span>Subtotal</span>
                    <span>₹{cart.subtotal}</span>
                  </div>
                  <div className="flex justify-between text-[#57534e]">
                    <span>Delivery fee</span>
                    <span>₹{cart.delivery_fee}</span>
                  </div>
                  <div className="flex justify-between text-[#57534e]">
                    <span>Taxes (5% GST)</span>
                    <span>₹{cart.taxes}</span>
                  </div>
                  <div className="border-t border-[#e7e2da] pt-1.5 flex justify-between font-bold text-sm text-[#1c1917]">
                    <span>Total</span>
                    <span>₹{cart.total}</span>
                  </div>
                </div>

                {cart.budget_warning && (
                  <div className="rounded-xl bg-amber-50 border border-amber-200 p-2.5 text-[11px] text-amber-900 flex items-start gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-600 mt-0.5" />
                    <span>{cart.budget_warning}</span>
                  </div>
                )}

                {cart.requires_high_value_confirm && (
                  <div className="rounded-xl bg-amber-50 border border-amber-300 p-3 text-[11px] text-amber-900 flex items-start gap-1.5">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                    <span>
                      Total exceeds <strong>₹2,000</strong>. Extra confirmation is
                      required in code before placing.
                    </span>
                  </div>
                )}

                {preview ? (
                  <div className="rounded-2xl border-2 border-[#e85d04] bg-[#fff9f5] p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold text-[#c2410c]">
                        Confirm Order Preview
                      </span>
                      <span className="text-[10px] font-mono text-[#78716c]">
                        ID: {preview.confirmation_id.slice(0, 8)}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#57534e]">
                      To: {preview.delivery_address}
                    </p>
                    {preview.requires_high_value_confirm && highValueStepConfirmed ? (
                      <button
                        disabled={placingOrder}
                        onClick={() => handleConfirmPreview(true)}
                        className="w-full rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold py-2.5 cursor-pointer disabled:opacity-60"
                      >
                        {placingOrder
                          ? "Placing..."
                          : `Yes, place high-value order (₹${preview.total})`}
                      </button>
                    ) : (
                      <button
                        disabled={placingOrder}
                        onClick={() => handleConfirmPreview(false)}
                        className="w-full rounded-xl bg-[#e85d04] hover:bg-[#dc2f02] text-white text-xs font-bold py-2.5 cursor-pointer disabled:opacity-60"
                      >
                        {placingOrder
                          ? "Placing..."
                          : preview.requires_high_value_confirm
                            ? `Confirm Step 1 of 2 (₹${preview.total})`
                            : `Yes, Place Order (₹${preview.total})`}
                      </button>
                    )}
                    <button
                      onClick={() => {
                        setPreview(null);
                        setHighValueStepConfirmed(false);
                      }}
                      className="w-full text-[11px] font-semibold text-[#78716c] hover:text-[#1c1917] cursor-pointer"
                    >
                      Cancel preview
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={handlePreviewOrder}
                    disabled={!cart.safety_ok}
                    className="w-full rounded-xl bg-[#1c1917] hover:bg-[#332e2a] disabled:opacity-40 text-white text-xs font-bold py-2.5 transition cursor-pointer"
                  >
                    Preview Order
                  </button>
                )}
              </>
            )}
          </div>

          <div className="px-4 py-2.5 border-t border-[#e7e2da] bg-[#faf8f5] flex items-center justify-between text-[10px] text-[#78716c]">
            <span className="inline-flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
              Guardrails active
            </span>
            <span className="font-mono">
              {status ? `${status.restaurantCount}R · ${status.dishCount}D` : "MCP v2"}
            </span>
          </div>
        </aside>
      </div>

      {/* Toast */}
      {toast && (
        <div
          className={`fixed bottom-4 left-1/2 -translate-x-1/2 z-50 rounded-xl px-4 py-2.5 text-xs font-semibold shadow-lg border ${
            toast.kind === "ok"
              ? "bg-[#1c1917] text-white border-[#1c1917]"
              : "bg-red-600 text-white border-red-700"
          }`}
        >
          {toast.text}
        </div>
      )}

      <ProfileModal
        open={profileOpen}
        user={user}
        onClose={() => setProfileOpen(false)}
        onUpdated={(u) => {
          setUser(u);
          setPreview(null);
          refreshCart();
        }}
      />
    </div>
  );
}
