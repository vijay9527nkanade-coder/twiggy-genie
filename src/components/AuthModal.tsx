"use client";

import { useState } from "react";
import { ShieldCheck, Sparkles, X } from "lucide-react";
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

export function AuthModal({
  open,
  onClose,
  onSuccess,
}: {
  open: boolean;
  onClose?: () => void;
  onSuccess: (user: UserProfile, token: string) => void;
}) {
  const [mode, setMode] = useState<"signup" | "login">("signup");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [city, setCity] = useState("Bengaluru");
  const [diet, setDiet] = useState("veg");
  const [allergens, setAllergens] = useState<string[]>(["peanut"]);
  const [defaultBudget, setDefaultBudget] = useState("350");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  if (!open) return null;

  const toggleAllergen = (id: string) => {
    setAllergens((prev) =>
      prev.includes(id) ? prev.filter((a) => a !== id) : [...prev, id]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const endpoint = mode === "signup" ? "/api/auth/signup" : "/api/auth/login";
      const payload =
        mode === "signup"
          ? {
              name: name.trim() || undefined,
              email,
              password,
              city,
              diet,
              allergens,
              defaultBudget: defaultBudget ? Number(defaultBudget) : null,
            }
          : { email, password };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Authentication failed.");
        return;
      }
      onSuccess(data.user, data.token);
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
      <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl border border-[#e7e2da] overflow-hidden">
        <div className="bg-gradient-to-r from-[#e85d04] to-[#f48c06] px-6 py-5 text-white flex items-start justify-between">
          <div>
            <div className="flex items-center gap-2 text-lg font-bold tracking-tight">
              <Sparkles className="w-5 h-5" />
              Twiggy Genie
            </div>
            <p className="text-orange-50 text-xs mt-1">
              Safe, allergen-checked food ordering powered by MCP
            </p>
          </div>
          {onClose && (
            <button
              onClick={onClose}
              className="rounded-lg p-1 hover:bg-white/20 transition"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        <div className="p-6">
          <div className="flex rounded-xl bg-[#f3efe9] p-1 mb-5">
            <button
              type="button"
              onClick={() => {
                setMode("signup");
                setError(null);
              }}
              className={`flex-1 rounded-lg py-2 text-sm font-semibold transition ${
                mode === "signup"
                  ? "bg-white text-[#1c1917] shadow-xs"
                  : "text-[#6b6257] hover:text-[#1c1917]"
              }`}
            >
              Create Account
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("login");
                setError(null);
              }}
              className={`flex-1 rounded-lg py-2 text-sm font-semibold transition ${
                mode === "login"
                  ? "bg-white text-[#1c1917] shadow-xs"
                  : "text-[#6b6257] hover:text-[#1c1917]"
              }`}
            >
              Log In
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === "signup" && (
              <div>
                <label className="block text-xs font-semibold text-[#57534e] mb-1">
                  Name
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Aarav Kulkarni"
                  className="w-full rounded-xl border border-[#e7e2da] px-3.5 py-2.5 text-sm focus:border-[#e85d04] focus:outline-none focus:ring-2 focus:ring-orange-100"
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#57534e] mb-1">
                  Email
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full rounded-xl border border-[#e7e2da] px-3.5 py-2.5 text-sm focus:border-[#e85d04] focus:outline-none focus:ring-2 focus:ring-orange-100"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#57534e] mb-1">
                  Password
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Min 8 characters"
                  className="w-full rounded-xl border border-[#e7e2da] px-3.5 py-2.5 text-sm focus:border-[#e85d04] focus:outline-none focus:ring-2 focus:ring-orange-100"
                />
              </div>
            </div>

            {mode === "signup" && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#57534e] mb-1">
                      City
                    </label>
                    <select
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      className="w-full rounded-xl border border-[#e7e2da] px-3 py-2.5 text-sm bg-white focus:border-[#e85d04] focus:outline-none"
                    >
                      {CITIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#57534e] mb-1">
                      Default Budget (₹)
                    </label>
                    <input
                      type="number"
                      min={50}
                      max={10000}
                      value={defaultBudget}
                      onChange={(e) => setDefaultBudget(e.target.value)}
                      placeholder="350"
                      className="w-full rounded-xl border border-[#e7e2da] px-3.5 py-2.5 text-sm focus:border-[#e85d04] focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#57534e] mb-1.5">
                    Diet Preference (enforced strictly in code)
                  </label>
                  <div className="grid grid-cols-4 gap-2">
                    {DIETS.map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => setDiet(d.id)}
                        className={`rounded-xl border px-2 py-2 text-xs font-semibold transition ${
                          diet === d.id
                            ? "border-[#e85d04] bg-[#fff1e6] text-[#c2410c]"
                            : "border-[#e7e2da] text-[#57534e] hover:bg-[#faf8f5]"
                        }`}
                      >
                        {d.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#57534e] mb-1.5">
                    Allergens to Block (enforced strictly in code)
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {ALLERGENS.map((a) => {
                      const active = allergens.includes(a.id);
                      return (
                        <button
                          key={a.id}
                          type="button"
                          onClick={() => toggleAllergen(a.id)}
                          className={`rounded-full px-3 py-1 text-xs font-medium border transition ${
                            active
                              ? "border-red-400 bg-red-50 text-red-700"
                              : "border-[#e7e2da] bg-white text-[#57534e] hover:bg-[#faf8f5]"
                          }`}
                        >
                          {active ? `✕ ${a.label}` : a.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            {error && (
              <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700 font-medium">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-xl bg-[#e85d04] hover:bg-[#dc2f02] disabled:opacity-60 text-white font-semibold py-2.5 text-sm shadow-sm transition cursor-pointer"
            >
              {loading
                ? "Please wait..."
                : mode === "signup"
                  ? "Start Ordering Safely"
                  : "Log In"}
            </button>

            <div className="flex items-center justify-center gap-1.5 text-[11px] text-[#78716c]">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
              Per-user token isolation · Password hashed with scrypt
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
