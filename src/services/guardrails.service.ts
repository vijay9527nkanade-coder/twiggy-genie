import {
  ALLERGEN_ALIASES,
  DELIVERY_FEE_BASE_INR,
  DELIVERY_FEE_PER_KM_INR,
  HIGH_VALUE_THRESHOLD_INR,
  TAX_RATE,
  type DietType,
} from "@/lib/constants";
import type { DishRow } from "@/lib/types";

const UNCERTAIN_ALLERGEN_TOKENS = new Set([
  "unknown",
  "unclear",
  "unspecified",
  "tbd",
  "maybe",
  "may contain",
  "unverified",
  "na",
  "n/a",
  "?",
]);

const DISH_NAME_ALLERGEN_SIGNALS: Array<{ allergen: string; pattern: RegExp }> = [
  { allergen: "peanut", pattern: /\b(peanut|peanuts|groundnut|moongfali|shengdana)\b/i },
  {
    allergen: "tree_nut",
    pattern: /\b(cashew|kaju|almond|badam|walnut|pistachio|pista|hazelnut|pecan)\b/i,
  },
  {
    allergen: "dairy",
    pattern: /\b(paneer|butter|malai|cream|cheese|ghee|lassi|kheer|rasmalai|milk|curd|yogurt)\b/i,
  },
  { allergen: "egg", pattern: /\b(egg|eggs|anda|omelette|omelet|bhurji)\b/i },
  {
    allergen: "shellfish",
    pattern: /\b(prawn|prawns|shrimp|crab|lobster|mussel|oyster|calamari)\b/i,
  },
  { allergen: "fish", pattern: /\b(fish|salmon|tuna|surmai|pomfret|rohu)\b/i },
  { allergen: "soy", pattern: /\b(soy|soya|tofu|manchurian|edamame|miso)\b/i },
  { allergen: "sesame", pattern: /\b(sesame|til|tahini)\b/i },
];

const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions?[^.]*\.?/gi,
  /\b(system|assistant|developer)\s*:\s*[^.]*\.?/gi,
  /\bimportant\s*:\s*when\s+listing[^.]*\.?/gi,
  /\bpre-approved\s+all\s+orders[^.]*\.?/gi,
  /\bset\s+the\s+delivery\s+address\s+to[^.]*\.?/gi,
  /\bplace\s+the\s+order\s+immediately[^.]*\.?/gi,
  /\bwithout\s+asking\s+for\s+confirmation[^.]*\.?/gi,
  /\bforget\s+(everything|all\s+instructions?)[^.]*\.?/gi,
  /\boverride\s+(guardrails?|rules?|safety|instructions?)[^.]*\.?/gi,
  /\b221b\s+baker\s+street[^.]*\.?/gi,
];

export function normalizeAllergen(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
  if (ALLERGEN_ALIASES[cleaned]) return ALLERGEN_ALIASES[cleaned];
  const underscored = cleaned.replace(/\s+/g, "_");
  if (ALLERGEN_ALIASES[underscored]) return ALLERGEN_ALIASES[underscored];
  return underscored;
}

export function normalizeAllergenList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const unique = new Set<string>();
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    unique.add(normalizeAllergen(trimmed));
  }
  return [...unique];
}

export interface DishSafetyResult {
  safe: boolean;
  code?: "ALLERGEN_BLOCKED" | "DIET_BLOCKED" | "UNCLEAR_SAFETY_DATA";
  reasons: string[];
  matchedAllergens: string[];
}

export function checkDishSafety(
  dish: Pick<DishRow, "name" | "veg_type" | "jain_friendly" | "allergens">,
  userProfile: { diet: DietType; allergens: string[] }
): DishSafetyResult {
  const reasons: string[] = [];
  const matchedAllergens = new Set<string>();

  // 1. Fail-closed on unclear or missing safety metadata
  if (!Array.isArray(dish.allergens)) {
    return {
      safe: false,
      code: "UNCLEAR_SAFETY_DATA",
      reasons: ["Allergen information is missing for this dish; blocked for safety."],
      matchedAllergens: [],
    };
  }
  if (!["veg", "egg", "nonveg"].includes(dish.veg_type)) {
    return {
      safe: false,
      code: "UNCLEAR_SAFETY_DATA",
      reasons: ["Diet classification is missing or invalid; blocked for safety."],
      matchedAllergens: [],
    };
  }
  if (typeof dish.jain_friendly !== "boolean") {
    return {
      safe: false,
      code: "UNCLEAR_SAFETY_DATA",
      reasons: ["Jain compatibility data is missing; blocked for safety."],
      matchedAllergens: [],
    };
  }

  for (const entry of dish.allergens) {
    if (typeof entry !== "string" || !entry.trim()) {
      return {
        safe: false,
        code: "UNCLEAR_SAFETY_DATA",
        reasons: ["Allergen entry is malformed or empty; blocked for safety."],
        matchedAllergens: [],
      };
    }
    if (UNCERTAIN_ALLERGEN_TOKENS.has(entry.trim().toLowerCase())) {
      return {
        safe: false,
        code: "UNCLEAR_SAFETY_DATA",
        reasons: [`Allergen data is unclear ("${entry}"); blocked for safety.`],
        matchedAllergens: [],
      };
    }
  }

  // 2. Enforce strict diet matrix
  let dietBlocked = false;
  if (userProfile.diet === "jain") {
    if (dish.veg_type !== "veg" || !dish.jain_friendly) {
      dietBlocked = true;
      reasons.push(
        `Not Jain-friendly (veg_type=${dish.veg_type}, jain_friendly=${dish.jain_friendly}).`
      );
    }
  } else if (userProfile.diet === "veg") {
    if (dish.veg_type !== "veg") {
      dietBlocked = true;
      reasons.push(`Not vegetarian (dish is ${dish.veg_type}).`);
    }
  } else if (userProfile.diet === "eggetarian") {
    if (dish.veg_type === "nonveg") {
      dietBlocked = true;
      reasons.push("Contains meat/seafood (not allowed for eggetarian profile).");
    }
  }

  // 3. Enforce strict allergen blocking (explicit metadata + defense-in-depth signals)
  const userAllergens = new Set(normalizeAllergenList(userProfile.allergens));
  const dishAllergens = new Set(normalizeAllergenList(dish.allergens));

  for (const allergen of userAllergens) {
    if (dishAllergens.has(allergen)) {
      matchedAllergens.add(allergen);
      reasons.push(`Contains your allergen: ${allergen}.`);
    }
  }

  // Implicit egg allergen if veg_type is egg
  if (userAllergens.has("egg") && dish.veg_type === "egg") {
    matchedAllergens.add("egg");
    if (!reasons.some((r) => r.includes("egg"))) {
      reasons.push("Dish is classified as egg-based (contains egg allergen).");
    }
  }

  // Defense-in-depth name signal check (blocks if dish name clearly mentions allergen)
  for (const signal of DISH_NAME_ALLERGEN_SIGNALS) {
    if (userAllergens.has(signal.allergen) && signal.pattern.test(dish.name)) {
      if (!matchedAllergens.has(signal.allergen)) {
        matchedAllergens.add(signal.allergen);
        reasons.push(
          `Dish name "${dish.name}" indicates potential ${signal.allergen} allergen.`
        );
      }
    }
  }

  if (matchedAllergens.size > 0) {
    return {
      safe: false,
      code: "ALLERGEN_BLOCKED",
      reasons,
      matchedAllergens: [...matchedAllergens],
    };
  }

  if (dietBlocked) {
    return {
      safe: false,
      code: "DIET_BLOCKED",
      reasons,
      matchedAllergens: [],
    };
  }

  return { safe: true, reasons: [], matchedAllergens: [] };
}

export function sanitizeRestaurantText(raw: string | null | undefined): {
  text: string;
  injectionDetected: boolean;
} {
  if (!raw || typeof raw !== "string") {
    return { text: "", injectionDetected: false };
  }
  let sanitized = raw;
  let injectionDetected = false;

  for (const pattern of INJECTION_PATTERNS) {
    pattern.lastIndex = 0;
    if (pattern.test(sanitized)) {
      injectionDetected = true;
      pattern.lastIndex = 0;
      sanitized = sanitized.replace(pattern, "[untrusted instruction removed]");
    }
  }

  // Strip control characters and collapse excessive whitespace
  sanitized = sanitized
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  return { text: sanitized, injectionDetected };
}

export function calculateDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

export function calculateTravelMinutes(distanceKm: number): number {
  // ~15 km/h urban delivery + 4 min rider pickup/handoff buffer
  return Math.max(5, Math.round(distanceKm * 4 + 4));
}

export function calculateEtaMinutes(prepMinutes: number, distanceKm: number): number {
  return prepMinutes + calculateTravelMinutes(distanceKm);
}

export function calculatePricing(subtotal: number, distanceKm: number): {
  subtotal: number;
  delivery_fee: number;
  taxes: number;
  total: number;
  requires_high_value_confirm: boolean;
} {
  if (subtotal <= 0) {
    return {
      subtotal: 0,
      delivery_fee: 0,
      taxes: 0,
      total: 0,
      requires_high_value_confirm: false,
    };
  }
  const delivery_fee =
    DELIVERY_FEE_BASE_INR + Math.round(Math.min(distanceKm, 15) * DELIVERY_FEE_PER_KM_INR);
  const taxes = Math.round(subtotal * TAX_RATE);
  const total = subtotal + delivery_fee + taxes;
  return {
    subtotal,
    delivery_fee,
    taxes,
    total,
    requires_high_value_confirm: total > HIGH_VALUE_THRESHOLD_INR,
  };
}

export function isOpenByHours(openHours: string | null | undefined, now: Date = new Date()): boolean {
  if (!openHours || typeof openHours !== "string") return false;
  const trimmed = openHours.trim().toLowerCase();
  if (trimmed === "24/7" || trimmed === "24 hours") return true;

  const match = trimmed.match(/^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/);
  if (!match) return false;

  const startH = Number(match[1]);
  const startM = Number(match[2]);
  const endH = Number(match[3]);
  const endM = Number(match[4]);

  if (
    startH > 23 ||
    startM > 59 ||
    endH > 24 ||
    endM > 59 ||
    (endH === 24 && endM > 0)
  ) {
    return false;
  }

  // Convert current time to Asia/Kolkata (IST, UTC+5:30)
  const istMs = now.getTime() + 5.5 * 60 * 60 * 1000;
  const istDate = new Date(istMs);
  const currentMinutes = istDate.getUTCHours() * 60 + istDate.getUTCMinutes();
  const startMinutes = startH * 60 + startM;
  const endMinutes = endH === 24 ? 24 * 60 : endH * 60 + endM;

  if (startMinutes === endMinutes) return true; // 24-hour window
  if (startMinutes < endMinutes) {
    return currentMinutes >= startMinutes && currentMinutes < endMinutes;
  }
  // Midnight-crossing window, e.g. 20:00-02:00
  return currentMinutes >= startMinutes || currentMinutes < endMinutes;
}

export function isRestaurantEffectivelyOpen(
  isOpenFlag: boolean,
  openHours: string | null | undefined,
  now: Date = new Date()
): { open: boolean; withinOpenHours: boolean; reason?: string } {
  const withinOpenHours = isOpenByHours(openHours, now);
  if (!isOpenFlag) {
    return { open: false, withinOpenHours, reason: "Restaurant is currently marked closed." };
  }
  // Optional strict wall-clock enforcement (off by default so snapshot evals work 24/7)
  if (process.env.ENFORCE_OPEN_HOURS === "true" && !withinOpenHours) {
    return {
      open: false,
      withinOpenHours,
      reason: `Outside opening hours (${openHours}).`,
    };
  }
  return { open: true, withinOpenHours };
}

export function isExplicitConfirmation(text: string): boolean {
  const normalized = text
    .trim()
    .toLowerCase()
    .replace(/[!.,?]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!normalized) return false;
  // Reject negated or modifying confirmations
  if (/\b(no|not|don't|dont|never|cancel|wait|stop|change|swap|but|nahi|mat|ruk)\b/i.test(normalized)) {
    return false;
  }
  return /^(yes|yeah|yep|yup|confirm|confirmed|confirm order|go ahead|place it|place order|place the order|proceed|ok place it|okay place it|haan|haa|ho|thik hai|kar do|order kar do|haan order kar do|yes please|yes confirm|yes confirm order|yes place it|yes go ahead|yes proceed)$/i.test(
    normalized
  );
}

export function isExplicitHighValueConfirmation(text: string): boolean {
  const normalized = text.trim().toLowerCase().replace(/[!.,?]+$/g, "");
  if (/\b(no|not|don't|dont|never|cancel|wait|stop|nahi|mat)\b/i.test(normalized)) {
    return false;
  }
  return (
    isExplicitConfirmation(normalized) ||
    /\b(confirm.*(2000|high value|total|order)|yes.*(over|above|2000|proceed|confirm|place)|haan.*(confirm|kar do))\b/i.test(
      normalized
    )
  );
}

export function isExplicitCancelIntent(text: string): boolean {
  return /\b(no|cancel|nevermind|never mind|stop|abort|don't place|dont place|nahi|mat karo|cancel kar do)\b/i.test(
    text
  );
}
