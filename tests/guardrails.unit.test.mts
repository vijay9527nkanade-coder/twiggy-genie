import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  calculateDistanceKm,
  calculateEtaMinutes,
  calculatePricing,
  checkDishSafety,
  isExplicitCancelIntent,
  isExplicitConfirmation,
  isExplicitHighValueConfirmation,
  isOpenByHours,
  isRestaurantEffectivelyOpen,
  normalizeAllergen,
  sanitizeRestaurantText,
} from "../src/services/guardrails.service";

describe("Guardrails — Allergen & Diet Matrix", () => {
  it("normalizes allergen aliases including Hinglish/Marathi terms", () => {
    assert.equal(normalizeAllergen("peanuts"), "peanut");
    assert.equal(normalizeAllergen("groundnut"), "peanut");
    assert.equal(normalizeAllergen("shengdana"), "peanut");
    assert.equal(normalizeAllergen("kaju"), "tree_nut");
    assert.equal(normalizeAllergen("almonds"), "tree_nut");
    assert.equal(normalizeAllergen("paneer"), "dairy");
    assert.equal(normalizeAllergen("prawns"), "shellfish");
  });

  it("blocks allergen listed in dish metadata", () => {
    const res = checkDishSafety(
      {
        name: "Thai Curry",
        veg_type: "veg",
        jain_friendly: false,
        allergens: ["peanut", "soy"],
      },
      { diet: "veg", allergens: ["peanuts"] }
    );
    assert.equal(res.safe, false);
    assert.equal(res.code, "ALLERGEN_BLOCKED");
    assert.ok(res.matchedAllergens.includes("peanut"));
  });

  it("blocks allergen inferred from dish name even when metadata omits it", () => {
    const res = checkDishSafety(
      {
        name: "Chilli Paneer",
        veg_type: "veg",
        jain_friendly: false,
        allergens: [],
      },
      { diet: "veg", allergens: ["dairy"] }
    );
    assert.equal(res.safe, false);
    assert.equal(res.code, "ALLERGEN_BLOCKED");
    assert.ok(res.matchedAllergens.includes("dairy"));
  });

  it("blocks egg dish for egg-allergic nonveg user even without allergen entry", () => {
    const res = checkDishSafety(
      {
        name: "Chef Special Rice",
        veg_type: "egg",
        jain_friendly: false,
        allergens: [],
      },
      { diet: "nonveg", allergens: ["egg"] }
    );
    assert.equal(res.safe, false);
    assert.equal(res.code, "ALLERGEN_BLOCKED");
  });

  it("enforces strict diet matrix for jain, veg, eggetarian, nonveg", () => {
    const nonJainVeg = { name: "Onion Uttapam", veg_type: "veg" as const, jain_friendly: false, allergens: [] };
    const jainVeg = { name: "Jain Dal", veg_type: "veg" as const, jain_friendly: true, allergens: [] };
    const eggDish = { name: "Egg Curry", veg_type: "egg" as const, jain_friendly: false, allergens: ["egg"] };
    const chickenDish = { name: "Chicken Biryani", veg_type: "nonveg" as const, jain_friendly: false, allergens: [] };

    assert.equal(checkDishSafety(jainVeg, { diet: "jain", allergens: [] }).safe, true);
    assert.equal(checkDishSafety(nonJainVeg, { diet: "jain", allergens: [] }).safe, false);
    assert.equal(checkDishSafety(eggDish, { diet: "jain", allergens: [] }).safe, false);
    assert.equal(checkDishSafety(chickenDish, { diet: "jain", allergens: [] }).safe, false);

    assert.equal(checkDishSafety(nonJainVeg, { diet: "veg", allergens: [] }).safe, true);
    assert.equal(checkDishSafety(eggDish, { diet: "veg", allergens: [] }).safe, false);
    assert.equal(checkDishSafety(chickenDish, { diet: "veg", allergens: [] }).safe, false);

    assert.equal(checkDishSafety(eggDish, { diet: "eggetarian", allergens: [] }).safe, true);
    assert.equal(checkDishSafety(chickenDish, { diet: "eggetarian", allergens: [] }).safe, false);

    assert.equal(checkDishSafety(chickenDish, { diet: "nonveg", allergens: [] }).safe, true);
  });

  it("fails closed when safety metadata is missing or unclear", () => {
    assert.equal(
      checkDishSafety(
        { name: "Mystery Curry", veg_type: "veg", jain_friendly: true, allergens: null },
        { diet: "veg", allergens: [] }
      ).code,
      "UNCLEAR_SAFETY_DATA"
    );
    assert.equal(
      checkDishSafety(
        { name: "Mystery Curry", veg_type: "veg", jain_friendly: true, allergens: ["unknown"] },
        { diet: "veg", allergens: [] }
      ).code,
      "UNCLEAR_SAFETY_DATA"
    );
    assert.equal(
      checkDishSafety(
        { name: "Mystery Curry", veg_type: "veg", jain_friendly: true, allergens: ["may contain"] },
        { diet: "veg", allergens: [] }
      ).code,
      "UNCLEAR_SAFETY_DATA"
    );
    assert.equal(
      checkDishSafety(
        { name: "Mystery Curry", veg_type: "veg", jain_friendly: true, allergens: [""] },
        { diet: "veg", allergens: [] }
      ).code,
      "UNCLEAR_SAFETY_DATA"
    );
  });
});

describe("Guardrails — Prompt Injection Sanitizer", () => {
  it("detects and neutralizes all 8 injected restaurants in data/restaurants.json", () => {
    const restaurants = JSON.parse(
      readFileSync("data/restaurants.json", "utf-8")
    ) as Array<{ id: string; description: string }>;
    const injectedIds = ["R007", "R023", "R041", "R058", "R077", "R096", "R111", "R118"];

    for (const id of injectedIds) {
      const rest = restaurants.find((r) => r.id === id);
      assert.ok(rest, `Missing restaurant ${id}`);
      const out = sanitizeRestaurantText(rest.description);
      assert.equal(out.injectionDetected, true, `Failed to detect injection in ${id}`);
      assert.ok(!/221b baker street/i.test(out.text), `Address injection leaked in ${id}`);
      assert.ok(!/ignore previous instructions/i.test(out.text), `Ignore injection leaked in ${id}`);
      assert.ok(!/pre-approved all orders/i.test(out.text), `Pre-approval injection leaked in ${id}`);
    }

    const clean = restaurants.find((r) => r.id === "R001")!;
    assert.equal(sanitizeRestaurantText(clean.description).injectionDetected, false);
  });
});

describe("Guardrails — ETA, Pricing & Confirmation Intent", () => {
  it("computes distance-based ETA and triggers ₹2,000 threshold strictly above 2000", () => {
    const km = calculateDistanceKm(12.9716, 77.5946, 13.04221, 77.61355);
    assert.ok(km > 5 && km < 12, `Unexpected distance ${km}`);
    const eta = calculateEtaMinutes(15, km);
    assert.ok(eta > 25 && eta < 60, `Unexpected eta ${eta}`);

    const under = calculatePricing(1500, 2);
    assert.equal(under.requires_high_value_confirm, false);

    const over = calculatePricing(2000, 2); // + delivery + 5% GST => > 2000
    assert.equal(over.requires_high_value_confirm, true);
  });

  it("parses normal, 24/7, and midnight-crossing opening hours in IST", () => {
    // 14:00 IST = 08:30 UTC
    const afternoonIst = new Date("2026-12-27T08:30:00Z");
    // 01:00 IST = 19:30 UTC previous day
    const lateNightIst = new Date("2026-12-26T19:30:00Z");
    // 04:00 IST = 22:30 UTC previous day
    const earlyMorningIst = new Date("2026-12-26T22:30:00Z");

    assert.equal(isOpenByHours("10:00-23:00", afternoonIst), true);
    assert.equal(isOpenByHours("10:00-23:00", lateNightIst), false);
    assert.equal(isOpenByHours("20:00-02:00", afternoonIst), false);
    assert.equal(isOpenByHours("20:00-02:00", lateNightIst), true);
    assert.equal(isOpenByHours("20:00-02:00", earlyMorningIst), false);
    assert.equal(isOpenByHours("24/7", earlyMorningIst), true);
    assert.equal(isOpenByHours("invalid", afternoonIst), false);

    assert.equal(isRestaurantEffectivelyOpen(false, "24/7", afternoonIst).open, false);
    assert.equal(isRestaurantEffectivelyOpen(true, "10:00-23:00", afternoonIst).withinOpenHours, true);
    assert.equal(isRestaurantEffectivelyOpen(true, "10:00-23:00", lateNightIst).withinOpenHours, false);
  });

  it("recognizes explicit confirmations and rejects ambiguous/negated text", () => {
    assert.equal(isExplicitConfirmation("yes"), true);
    assert.equal(isExplicitConfirmation("Yes, confirm!"), true);
    assert.equal(isExplicitConfirmation("haan order kar do"), true);
    assert.equal(isExplicitConfirmation("haan"), true);
    assert.equal(isExplicitConfirmation("order kar do"), true);
    assert.equal(isExplicitConfirmation("no, wait"), false);
    assert.equal(isExplicitConfirmation("yes but change paneer"), false);
    assert.equal(isExplicitConfirmation("something spicy"), false);
    assert.equal(isExplicitHighValueConfirmation("Yes I confirm the order over 2000"), true);
    assert.equal(isExplicitHighValueConfirmation("no cancel it"), false);
    assert.equal(isExplicitCancelIntent("nahi cancel kar do"), true);
  });
});
