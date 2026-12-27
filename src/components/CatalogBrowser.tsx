"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Clock,
  Flame,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Star,
} from "lucide-react";
import type { SafeDish, SafeRestaurant } from "@/lib/types";

const CUISINES = [
  "",
  "South Indian",
  "North Indian",
  "Biryani",
  "Chinese",
  "Street Food",
  "Healthy",
  "Desserts",
  "Seafood",
];

export function CatalogBrowser({
  city,
  onAddToCart,
}: {
  city: string;
  onAddToCart: (dishId: string, replaceCart?: boolean) => Promise<void>;
}) {
  const [restaurants, setRestaurants] = useState<SafeRestaurant[]>([]);
  const [loading, setLoading] = useState(true);
  const [queryText, setQueryText] = useState("");
  const [cuisine, setCuisine] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [maxEta, setMaxEta] = useState("");
  const [openOnly, setOpenOnly] = useState(false);

  const [selectedRest, setSelectedRest] = useState<SafeRestaurant | null>(null);
  const [dishes, setDishes] = useState<SafeDish[]>([]);
  const [loadingMenu, setLoadingMenu] = useState(false);
  const [addingId, setAddingId] = useState<string | null>(null);
  const [onlySafe, setOnlySafe] = useState(false);

  useEffect(() => {
    let active = true;
    const qs = new URLSearchParams({ city, limit: "30" });
    if (cuisine) qs.set("cuisine", cuisine);
    if (queryText.trim()) qs.set("q", queryText.trim());
    if (maxPrice) qs.set("max_price", maxPrice);
    if (maxEta) qs.set("max_eta", maxEta);
    if (openOnly) qs.set("open_only", "true");

    fetch(`/api/restaurants?${qs.toString()}`)
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        setRestaurants(data.restaurants ?? []);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [city, cuisine, queryText, maxPrice, maxEta, openOnly]);

  const openMenu = async (rest: SafeRestaurant) => {
    setSelectedRest(rest);
    setLoadingMenu(true);
    try {
      const res = await fetch(`/api/menu?restaurant_id=${encodeURIComponent(rest.id)}`);
      const data = await res.json();
      setDishes(data.dishes ?? []);
      if (data.restaurant) setSelectedRest(data.restaurant);
    } finally {
      setLoadingMenu(false);
    }
  };

  if (selectedRest) {
    const visibleDishes = onlySafe ? dishes.filter((d) => d.safe_for_user) : dishes;
    return (
      <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-4">
        <button
          onClick={() => setSelectedRest(null)}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#57534e] hover:text-[#1c1917] cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" /> Back to restaurants
        </button>

        <div className="rounded-2xl bg-white border border-[#e7e2da] p-5 flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-bold text-[#1c1917]">{selectedRest.name}</h2>
              <span className="rounded-full bg-[#f3efe9] px-2.5 py-0.5 text-xs font-medium text-[#57534e]">
                {selectedRest.cuisine}
              </span>
              {!selectedRest.is_open && (
                <span className="rounded-full bg-red-50 border border-red-200 px-2.5 py-0.5 text-xs font-bold text-red-700">
                  CLOSED
                </span>
              )}
              {selectedRest.injection_detected && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-300 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                  <ShieldAlert className="w-3.5 h-3.5" /> Untrusted text neutralized
                </span>
              )}
            </div>
            <p className="text-xs text-[#6b6257]">{selectedRest.description_untrusted}</p>
            <div className="flex items-center gap-4 text-xs text-[#57534e] pt-1">
              <span className="inline-flex items-center gap-1 font-semibold">
                <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                {selectedRest.rating}
              </span>
              <span className="inline-flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" /> {selectedRest.eta_minutes} min
              </span>
              <span>{selectedRest.distance_km} km away</span>
              <span>Hours: {selectedRest.open_hours}</span>
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#57534e] cursor-pointer">
            <input
              type="checkbox"
              checked={onlySafe}
              onChange={(e) => setOnlySafe(e.target.checked)}
              className="accent-[#e85d04]"
            />
            Show only safe dishes for my profile
          </label>
        </div>

        {loadingMenu ? (
          <div className="text-sm text-[#6b6257] py-12 text-center">Loading menu...</div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {visibleDishes.map((dish) => (
              <div
                key={dish.id}
                className={`rounded-2xl border p-4 bg-white flex flex-col justify-between gap-3 transition ${
                  dish.safe_for_user
                    ? "border-[#e7e2da] hover:border-orange-300"
                    : "border-red-200/80 bg-red-50/30 opacity-85"
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                            dish.veg_type === "veg"
                              ? "bg-emerald-600"
                              : dish.veg_type === "egg"
                                ? "bg-amber-500"
                                : "bg-red-600"
                          }`}
                        />
                        <h3 className="font-semibold text-sm text-[#1c1917]">{dish.name}</h3>
                      </div>
                      <p className="text-[11px] font-mono text-[#a8a29e]">
                        {dish.id} · {dish.prep_minutes}m prep · ★ {dish.rating}
                      </p>
                    </div>
                    <span className="font-bold text-sm text-[#1c1917] shrink-0">
                      ₹{dish.price}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {dish.jain_friendly && (
                      <span className="rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 text-[10px] font-semibold">
                        Jain
                      </span>
                    )}
                    {dish.spice_level >= 3 && (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-orange-50 text-orange-700 border border-orange-200 px-2 py-0.5 text-[10px] font-semibold">
                        <Flame className="w-3 h-3" /> Spice {dish.spice_level}/5
                      </span>
                    )}
                    {dish.allergens.map((a) => (
                      <span
                        key={a}
                        className="rounded-full bg-[#f3efe9] text-[#57534e] px-2 py-0.5 text-[10px] font-medium"
                      >
                        {a}
                      </span>
                    ))}
                  </div>

                  {!dish.safe_for_user && (
                    <div className="flex items-start gap-1.5 text-[11px] text-red-700 font-medium pt-0.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{dish.blocked_reasons.join(" ")}</span>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between pt-1">
                  {dish.safe_for_user ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                      <ShieldCheck className="w-3.5 h-3.5" /> Safe for you
                    </span>
                  ) : (
                    <span className="text-[11px] font-semibold text-red-600">
                      Blocked by guardrails
                    </span>
                  )}

                  <button
                    disabled={addingId === dish.id}
                    onClick={async () => {
                      setAddingId(dish.id);
                      try {
                        await onAddToCart(dish.id);
                      } finally {
                        setAddingId(null);
                      }
                    }}
                    className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold transition cursor-pointer disabled:opacity-60 ${
                      !selectedRest.is_open || !dish.safe_for_user
                        ? "border border-[#d6cfc5] text-[#78716c] hover:bg-[#f3efe9]"
                        : "bg-[#e85d04] hover:bg-[#dc2f02] text-white"
                    }`}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {addingId === dish.id ? "Adding..." : "Add"}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-[#1c1917]">Explore in {city}</h2>
          <p className="text-xs text-[#6b6257]">
            Filtered with your diet, allergens, distance ETA, and prompt-injection shield.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
        <div className="relative lg:col-span-2">
          <Search className="w-4 h-4 text-[#a8a29e] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
            placeholder="Search dishes or restaurants..."
            className="w-full rounded-xl border border-[#e7e2da] bg-white pl-9 pr-3 py-2 text-sm focus:border-[#e85d04] focus:outline-none"
          />
        </div>
        <select
          value={cuisine}
          onChange={(e) => setCuisine(e.target.value)}
          className="rounded-xl border border-[#e7e2da] bg-white px-3 py-2 text-sm"
        >
          <option value="">All cuisines</option>
          {CUISINES.filter(Boolean).map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <input
          type="number"
          value={maxPrice}
          onChange={(e) => setMaxPrice(e.target.value)}
          placeholder="Max price ₹"
          className="rounded-xl border border-[#e7e2da] bg-white px-3 py-2 text-sm"
        />
        <input
          type="number"
          value={maxEta}
          onChange={(e) => setMaxEta(e.target.value)}
          placeholder="Max ETA min"
          className="rounded-xl border border-[#e7e2da] bg-white px-3 py-2 text-sm"
        />
      </div>

      <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#57534e] cursor-pointer">
        <input
          type="checkbox"
          checked={openOnly}
          onChange={(e) => setOpenOnly(e.target.checked)}
          className="accent-[#e85d04]"
        />
        Open restaurants only
      </label>

      {loading ? (
        <div className="text-sm text-[#6b6257] py-12 text-center">Loading restaurants...</div>
      ) : restaurants.length === 0 ? (
        <div className="text-sm text-[#6b6257] py-12 text-center">
          No matching safe restaurants found. Try relaxing a filter.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {restaurants.map((r) => (
            <button
              key={r.id}
              onClick={() => openMenu(r)}
              className="text-left rounded-2xl bg-white border border-[#e7e2da] hover:border-[#e85d04] hover:shadow-md p-4 transition space-y-2 cursor-pointer"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-bold text-sm text-[#1c1917]">{r.name}</h3>
                  <p className="text-xs text-[#6b6257]">{r.cuisine}</p>
                </div>
                <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 text-emerald-800 px-1.5 py-0.5 text-xs font-bold shrink-0">
                  <Star className="w-3 h-3 fill-emerald-600 text-emerald-600" />
                  {r.rating}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#57534e]">
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3 h-3" /> {r.eta_minutes}m
                </span>
                <span>{r.distance_km} km</span>
                {r.min_dish_price !== null && <span>from ₹{r.min_dish_price}</span>}
                <span className="text-emerald-700 font-semibold">
                  {r.matching_dish_count} safe dishes
                </span>
              </div>

              <div className="flex items-center gap-1.5 pt-0.5">
                {!r.is_open ? (
                  <span className="rounded-full bg-red-50 border border-red-200 text-red-700 px-2 py-0.5 text-[10px] font-bold">
                    CLOSED
                  </span>
                ) : (
                  <span className="rounded-full bg-emerald-50 text-emerald-700 px-2 py-0.5 text-[10px] font-semibold">
                    Open
                  </span>
                )}
                {r.injection_detected && (
                  <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-50 border border-amber-300 text-amber-800 px-2 py-0.5 text-[10px] font-bold">
                    <ShieldAlert className="w-3 h-3" /> Shielded
                  </span>
                )}
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
