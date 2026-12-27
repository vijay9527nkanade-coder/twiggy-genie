"use client";

import { useState } from "react";
import { Check, Copy, KeyRound, ShieldCheck, X } from "lucide-react";
import type { UserProfile } from "@/lib/types";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Pune", "Chennai"];
const DIETS = [
  { id: "veg", label: "Vegetarian" },
  { id: "jain", label: "Jain" },
  { id: "eggetarian", label: "Eggetarian" },
  { id: "nonveg", label: "Non-Veg" },
];
const ALLERGENS = [
  { id: "peanut", label: "Peanuts" },
  { id: "tree_nut", label: "Tree Nuts" },
  { id: "dairy", label: "Dairy" },
  { id: "gluten", label: "Gluten" },
  { id: "soy", label: "Soy" },
  { id: "egg", label: "Egg" },
  { id: "shellfish", label: "Shellfish" },
];

export function ProfileModal({
  open,
  user,
  onClose,
  onUpdated,
}: {
  open: boolean;
  user: UserProfile;
  onClose: () => void;
  onUpdated: (user: UserProfile) => void;
}) {
  const [name, setName] = useState(user.name);
  const [address, setAddress] = useState(user.address);
  const [city, setCity] = useState(user.city);
  const [diet, setDiet] = useState<string>(user.diet);
  const [allergens, setAllergens] = useState<string[]>(user.allergens);
  const [defaultBudget, setDefaultBudget] = useState(
    user.defaultBudget ? String(user.defaultBudget) : ""
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const [mcpToken, setMcpToken] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const toggleAllergen = (id: string) => {
    setAllergens((prev) =>
      prev.includes(id) ? prev.filter((a) => a !== id) : [...prev, id]
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSavedMsg(null);
    try {
      const res = await fetch("/api/auth/me", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          address,
          city,
          diet,
          allergens,
          defaultBudget: defaultBudget ? Number(defaultBudget) : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to update profile.");
        return;
      }
      onUpdated(data.user);
      setSavedMsg("Profile saved. Any pending order confirmation was reset for safety.");
    } catch {
      setError("Network error while saving profile.");
    } finally {
      setSaving(false);
    }
  };

  const handleGenerateToken = async () => {
    setGenerating(true);
    try {
      const res = await fetch("/api/auth/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label: "mcp-inspector" }),
      });
      const data = await res.json();
      if (res.ok && data.token) {
        setMcpToken(data.token);
      }
    } finally {
      setGenerating(false);
    }
  };

  const handleCopy = async (text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const mcpUrl =
    typeof window !== "undefined" ? `${window.location.origin}/mcp` : "/mcp";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
      <div className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white shadow-2xl border border-[#e7e2da]">
        <div className="flex items-center justify-between border-b border-[#e7e2da] px-6 py-4 sticky top-0 bg-white">
          <div className="flex items-center gap-2 font-bold text-[#1c1917]">
            <ShieldCheck className="w-5 h-5 text-emerald-600" />
            Safety Profile & MCP Token
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 hover:bg-[#f3efe9] transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-6">
          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#57534e] mb-1">
                  Name
                </label>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-xl border border-[#e7e2da] px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#57534e] mb-1">
                  City
                </label>
                <select
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full rounded-xl border border-[#e7e2da] px-3 py-2 text-sm bg-white"
                >
                  {CITIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#57534e] mb-1">
                Delivery Address
              </label>
              <input
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full rounded-xl border border-[#e7e2da] px-3.5 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#57534e] mb-1">
                Default Budget (₹)
              </label>
              <input
                type="number"
                value={defaultBudget}
                onChange={(e) => setDefaultBudget(e.target.value)}
                placeholder="No default budget"
                className="w-full rounded-xl border border-[#e7e2da] px-3.5 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#57534e] mb-1.5">
                Diet
              </label>
              <div className="grid grid-cols-4 gap-2">
                {DIETS.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => setDiet(d.id)}
                    className={`rounded-xl border px-2 py-2 text-xs font-semibold transition cursor-pointer ${
                      diet === d.id
                        ? "border-[#e85d04] bg-[#fff1e6] text-[#c2410c]"
                        : "border-[#e7e2da] text-[#57534e]"
                    }`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#57534e] mb-1.5">
                Allergens to Block
              </label>
              <div className="flex flex-wrap gap-1.5">
                {ALLERGENS.map((a) => {
                  const active = allergens.includes(a.id);
                  return (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => toggleAllergen(a.id)}
                      className={`rounded-full px-3 py-1 text-xs font-medium border transition cursor-pointer ${
                        active
                          ? "border-red-400 bg-red-50 text-red-700"
                          : "border-[#e7e2da] text-[#57534e]"
                      }`}
                    >
                      {active ? `✕ ${a.label}` : a.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {error && (
              <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
                {error}
              </div>
            )}
            {savedMsg && (
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-700">
                {savedMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={saving}
              className="w-full rounded-xl bg-[#e85d04] hover:bg-[#dc2f02] text-white font-semibold py-2.5 text-sm cursor-pointer disabled:opacity-60"
            >
              {saving ? "Saving..." : "Save Profile"}
            </button>
          </form>

          <div className="border-t border-[#e7e2da] pt-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-bold text-[#1c1917]">
                <KeyRound className="w-4 h-4 text-[#e85d04]" />
                External MCP Client Access
              </div>
              <button
                type="button"
                onClick={handleGenerateToken}
                disabled={generating}
                className="rounded-lg bg-[#1c1917] text-white text-xs font-semibold px-3 py-1.5 hover:bg-[#332e2a] cursor-pointer disabled:opacity-60"
              >
                {generating ? "Generating..." : "Generate Bearer Token"}
              </button>
            </div>
            <p className="text-xs text-[#6b6257]">
              Connect Claude, Cursor, or MCP Inspector via Streamable HTTP to{" "}
              <code className="rounded bg-[#f3efe9] px-1.5 py-0.5 font-mono text-[11px]">
                {mcpUrl}
              </code>
            </p>
            {mcpToken && (
              <div className="rounded-xl bg-[#1c1917] text-emerald-300 p-3 flex items-center justify-between gap-2">
                <code className="text-[11px] font-mono break-all">{mcpToken}</code>
                <button
                  type="button"
                  onClick={() => handleCopy(mcpToken)}
                  className="shrink-0 rounded-lg bg-white/10 hover:bg-white/20 p-2 text-white cursor-pointer"
                  title="Copy token"
                >
                  {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
