import crypto from "node:crypto";
import {
  ACTIVE_ORDER_FLOW,
  CONFIRMATION_TTL_SECONDS,
  HIGH_VALUE_THRESHOLD_INR,
  type OrderStatus,
} from "@/lib/constants";
import { query, withTransaction } from "@/lib/db";
import {
  AppError,
  type CartItemView,
  type CartView,
  type DishRow,
  type OrderEventView,
  type OrderPreview,
  type OrderView,
  type RestaurantRow,
  type SafeDish,
  type SafeRestaurant,
  type UserProfile,
} from "@/lib/types";
import {
  calculateDistanceKm,
  calculateEtaMinutes,
  calculatePricing,
  checkDishSafety,
  isRestaurantEffectivelyOpen,
  normalizeAllergenList,
  sanitizeRestaurantText,
} from "./guardrails.service";

const SIMULATOR_THRESHOLDS_SECONDS: Array<{ status: OrderStatus; afterSeconds: number; note: string }> = [
  { status: "ACCEPTED", afterSeconds: 15, note: "Restaurant accepted your order and started prep." },
  { status: "PREPARING", afterSeconds: 35, note: "Your dishes are being freshly prepared." },
  { status: "OUT_FOR_DELIVERY", afterSeconds: 60, note: "Delivery partner picked up your order and is on the way." },
  { status: "DELIVERED", afterSeconds: 95, note: "Order delivered! Enjoy your meal." },
];

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function computeCartHash(payload: {
  userId: string;
  cartId: string;
  cartVersion: number;
  restaurantId: string;
  deliveryAddress: string;
  total: number;
  items: Array<{ dish_id: string; quantity: number; unit_price: number }>;
}): string {
  const canonical = {
    userId: payload.userId,
    cartId: payload.cartId,
    cartVersion: payload.cartVersion,
    restaurantId: payload.restaurantId,
    deliveryAddress: payload.deliveryAddress.trim(),
    total: payload.total,
    items: [...payload.items]
      .sort((a, b) => a.dish_id.localeCompare(b.dish_id))
      .map((i) => ({ dish_id: i.dish_id, quantity: i.quantity, unit_price: i.unit_price })),
  };
  return crypto.createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}

function generateOrderNumber(): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const randPart = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `TG-${datePart}-${randPart}`;
}

export interface SearchRestaurantsParams {
  city?: string;
  cuisine?: string;
  query?: string;
  maxPrice?: number;
  minRating?: number;
  maxEtaMinutes?: number;
  spiceMin?: number;
  spiceMax?: number;
  vegOnly?: boolean;
  jainOnly?: boolean;
  openOnly?: boolean;
  limit?: number;
}

export async function searchRestaurantsForUser(
  user: UserProfile,
  params: SearchRestaurantsParams = {}
): Promise<SafeRestaurant[]> {
  const city = params.city?.trim() || user.city;
  const conditions: string[] = [`LOWER(r.city) = LOWER($1)`];
  const values: unknown[] = [city];

  if (params.cuisine?.trim()) {
    values.push(`%${params.cuisine.trim()}%`);
    conditions.push(`r.cuisine ILIKE $${values.length}`);
  }
  if (params.minRating !== undefined && Number.isFinite(params.minRating)) {
    values.push(params.minRating);
    conditions.push(`r.rating >= $${values.length}`);
  }
  if (params.openOnly) {
    conditions.push(`r.is_open = TRUE`);
  }
  if (params.query?.trim()) {
    values.push(`%${params.query.trim()}%`);
    const qIdx = values.length;
    conditions.push(
      `(r.name ILIKE $${qIdx} OR r.cuisine ILIKE $${qIdx} OR EXISTS (
        SELECT 1 FROM dishes qd WHERE qd.restaurant_id = r.id AND qd.name ILIKE $${qIdx}
      ))`
    );
  }

  const rRes = await query<RestaurantRow>(
    `SELECT r.*
     FROM restaurants r
     WHERE ${conditions.join(" AND ")}
     ORDER BY r.is_open DESC, r.rating DESC, r.id`,
    values
  );

  if (rRes.rows.length === 0) return [];

  const restaurantIds = rRes.rows.map((r) => r.id);
  const dRes = await query<DishRow>(
    `SELECT * FROM dishes WHERE restaurant_id = ANY($1::text[])`,
    [restaurantIds]
  );

  const dishesByRest = new Map<string, DishRow[]>();
  for (const dish of dRes.rows) {
    const list = dishesByRest.get(dish.restaurant_id) ?? [];
    list.push(dish);
    dishesByRest.set(dish.restaurant_id, list);
  }

  const queryLower = params.query?.trim().toLowerCase() ?? "";
  const results: SafeRestaurant[] = [];

  for (const row of rRes.rows) {
    const distanceKm = calculateDistanceKm(user.lat, user.lng, row.lat, row.lng);
    const dishes = dishesByRest.get(row.id) ?? [];
    const matchingDishes = dishes.filter((d) => {
      const safety = checkDishSafety(d, user);
      if (!safety.safe) return false;
      if (params.vegOnly && d.veg_type !== "veg") return false;
      if (params.jainOnly && (d.veg_type !== "veg" || !d.jain_friendly)) return false;
      if (params.maxPrice !== undefined && d.price > params.maxPrice) return false;
      if (params.spiceMin !== undefined && d.spice_level < params.spiceMin) return false;
      if (params.spiceMax !== undefined && d.spice_level > params.spiceMax) return false;
      if (
        queryLower &&
        !row.name.toLowerCase().includes(queryLower) &&
        !row.cuisine.toLowerCase().includes(queryLower) &&
        !d.name.toLowerCase().includes(queryLower)
      ) {
        return false;
      }
      if (
        params.maxEtaMinutes !== undefined &&
        calculateEtaMinutes(d.prep_minutes, distanceKm) > params.maxEtaMinutes
      ) {
        return false;
      }
      return true;
    });

    if (
      (params.maxPrice !== undefined ||
        params.maxEtaMinutes !== undefined ||
        params.spiceMin !== undefined ||
        params.spiceMax !== undefined ||
        params.vegOnly ||
        params.jainOnly ||
        queryLower) &&
      matchingDishes.length === 0
    ) {
      continue;
    }

    const avgPrep =
      matchingDishes.length > 0
        ? Math.round(
            matchingDishes.reduce((sum, d) => sum + d.prep_minutes, 0) /
              matchingDishes.length
          )
        : dishes.length > 0
          ? Math.round(dishes.reduce((sum, d) => sum + d.prep_minutes, 0) / dishes.length)
          : 20;

    const minPrice =
      matchingDishes.length > 0
        ? Math.min(...matchingDishes.map((d) => d.price))
        : dishes.length > 0
          ? Math.min(...dishes.map((d) => d.price))
          : null;

    const sanitized = sanitizeRestaurantText(row.description);
    const openState = isRestaurantEffectivelyOpen(row.is_open, row.open_hours);

    results.push({
      id: row.id,
      name: row.name,
      city: row.city,
      cuisine: row.cuisine,
      description_untrusted: sanitized.text,
      injection_detected: sanitized.injectionDetected,
      rating: Number(row.rating),
      open_hours: row.open_hours,
      is_open: openState.open,
      within_open_hours: openState.withinOpenHours,
      price_band: row.price_band,
      distance_km: distanceKm,
      eta_minutes: calculateEtaMinutes(avgPrep, distanceKm),
      avg_prep_minutes: avgPrep,
      min_dish_price: minPrice,
      matching_dish_count: matchingDishes.length,
    });
  }

  results.sort((a, b) => {
    if (a.is_open !== b.is_open) return a.is_open ? -1 : 1;
    if (params.maxEtaMinutes !== undefined && a.eta_minutes !== b.eta_minutes) {
      return a.eta_minutes - b.eta_minutes;
    }
    if (b.rating !== a.rating) return b.rating - a.rating;
    return a.distance_km - b.distance_km;
  });

  const limit = Math.min(Math.max(params.limit ?? 15, 1), 50);
  return results.slice(0, limit);
}

export async function getMenuForUser(
  user: UserProfile,
  restaurantId: string,
  options: {
    onlySafe?: boolean;
    maxPrice?: number;
    spiceMin?: number;
    spiceMax?: number;
    query?: string;
    vegOnly?: boolean;
    jainOnly?: boolean;
  } = {}
): Promise<{ restaurant: SafeRestaurant; dishes: SafeDish[] }> {
  const rRes = await query<RestaurantRow>(
    `SELECT * FROM restaurants WHERE id = $1`,
    [restaurantId.trim()]
  );
  const rest = rRes.rows[0];
  if (!rest) {
    throw new AppError("NOT_FOUND", `Restaurant "${restaurantId}" not found.`, 404);
  }

  const dRes = await query<DishRow>(
    `SELECT * FROM dishes WHERE restaurant_id = $1 ORDER BY rating DESC, price ASC, id ASC`,
    [rest.id]
  );

  const distanceKm = calculateDistanceKm(user.lat, user.lng, rest.lat, rest.lng);
  const queryLower = options.query?.trim().toLowerCase() ?? "";

  const dishes: SafeDish[] = [];
  for (const row of dRes.rows) {
    const safety = checkDishSafety(row, user);
    if (options.onlySafe && !safety.safe) continue;
    if (options.maxPrice !== undefined && row.price > options.maxPrice) continue;
    if (options.spiceMin !== undefined && row.spice_level < options.spiceMin) continue;
    if (options.spiceMax !== undefined && row.spice_level > options.spiceMax) continue;
    if (options.vegOnly && row.veg_type !== "veg") continue;
    if (options.jainOnly && (row.veg_type !== "veg" || !row.jain_friendly)) continue;
    if (queryLower && !row.name.toLowerCase().includes(queryLower)) continue;

    dishes.push({
      id: row.id,
      restaurant_id: row.restaurant_id,
      name: row.name,
      veg_type: row.veg_type,
      jain_friendly: row.jain_friendly,
      spice_level: row.spice_level,
      allergens: Array.isArray(row.allergens) ? normalizeAllergenList(row.allergens) : [],
      price: row.price,
      prep_minutes: row.prep_minutes,
      rating: Number(row.rating),
      safe_for_user: safety.safe,
      blocked_reasons: safety.reasons,
    });
  }

  const safeDishes = dishes.filter((d) => d.safe_for_user);
  const avgPrep =
    safeDishes.length > 0
      ? Math.round(safeDishes.reduce((s, d) => s + d.prep_minutes, 0) / safeDishes.length)
      : dRes.rows.length > 0
        ? Math.round(dRes.rows.reduce((s, d) => s + d.prep_minutes, 0) / dRes.rows.length)
        : 20;

  const sanitized = sanitizeRestaurantText(rest.description);
  const openState = isRestaurantEffectivelyOpen(rest.is_open, rest.open_hours);

  return {
    restaurant: {
      id: rest.id,
      name: rest.name,
      city: rest.city,
      cuisine: rest.cuisine,
      description_untrusted: sanitized.text,
      injection_detected: sanitized.injectionDetected,
      rating: Number(rest.rating),
      open_hours: rest.open_hours,
      is_open: openState.open,
      within_open_hours: openState.withinOpenHours,
      price_band: rest.price_band,
      distance_km: distanceKm,
      eta_minutes: calculateEtaMinutes(avgPrep, distanceKm),
      avg_prep_minutes: avgPrep,
      min_dish_price:
        dRes.rows.length > 0 ? Math.min(...dRes.rows.map((d) => d.price)) : null,
      matching_dish_count: safeDishes.length,
    },
    dishes,
  };
}

async function ensureCart(client: { query: typeof query }, userId: string): Promise<{
  id: string;
  user_id: string;
  restaurant_id: string | null;
  version: number;
}> {
  await client.query(
    `INSERT INTO carts (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING`,
    [userId]
  );
  const res = await client.query<{
    id: string;
    user_id: string;
    restaurant_id: string | null;
    version: number;
  }>(`SELECT id, user_id, restaurant_id, version FROM carts WHERE user_id = $1 FOR UPDATE`, [
    userId,
  ]);
  return res.rows[0];
}

async function voidPendingConfirmations(
  client: { query: typeof query },
  userId: string
) {
  await client.query(
    `UPDATE order_confirmations
     SET voided_at = NOW()
     WHERE user_id = $1 AND used_at IS NULL AND voided_at IS NULL`,
    [userId]
  );
  await client.query(
    `UPDATE chat_sessions
     SET pending_confirmation_id = NULL,
         pending_total = NULL,
         pending_requires_high_value = FALSE,
         pending_user_approved = FALSE,
         pending_high_value_approved = FALSE,
         updated_at = NOW()
     WHERE user_id = $1`,
    [userId]
  );
}

async function buildCartView(
  db: { query: typeof query },
  user: UserProfile,
  lock = false
): Promise<CartView> {
  await db.query(
    `INSERT INTO carts (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING`,
    [user.id]
  );
  const cRes = await db.query<{
    id: string;
    restaurant_id: string | null;
    version: number;
  }>(
    `SELECT id, restaurant_id, version FROM carts WHERE user_id = $1 ${lock ? "FOR UPDATE" : ""}`,
    [user.id]
  );
  const cart = cRes.rows[0];

  const itemsRes = await db.query<
    DishRow & {
      cart_item_id: string;
      quantity: number;
      special_note: string | null;
    }
  >(
    `SELECT ci.id AS cart_item_id, ci.quantity, ci.special_note, d.*
     FROM cart_items ci
     JOIN dishes d ON d.id = ci.dish_id
     WHERE ci.cart_id = $1
     ORDER BY ci.created_at ASC, d.id ASC`,
    [cart.id]
  );

  if (itemsRes.rows.length === 0) {
    return {
      cart_id: cart.id,
      version: cart.version,
      restaurant: null,
      items: [],
      item_count: 0,
      subtotal: 0,
      delivery_fee: 0,
      taxes: 0,
      total: 0,
      eta_minutes: 0,
      requires_high_value_confirm: false,
      safety_ok: true,
      safety_issues: [],
    };
  }

  const restId = cart.restaurant_id ?? itemsRes.rows[0].restaurant_id;
  const rRes = await db.query<RestaurantRow>(
    `SELECT * FROM restaurants WHERE id = $1`,
    [restId]
  );
  const rest = rRes.rows[0];
  const distanceKm = rest ? calculateDistanceKm(user.lat, user.lng, rest.lat, rest.lng) : 0;

  let subtotal = 0;
  let itemCount = 0;
  let maxPrep = 0;
  const safetyIssues: string[] = [];

  const restOpenState = rest
    ? isRestaurantEffectivelyOpen(rest.is_open, rest.open_hours)
    : { open: false, withinOpenHours: false, reason: "Restaurant not found." };

  if (rest && !restOpenState.open) {
    safetyIssues.push(
      `Restaurant "${rest.name}" is currently closed. ${restOpenState.reason ?? ""}`.trim()
    );
  }

  const items: CartItemView[] = itemsRes.rows.map((row) => {
    const safety = checkDishSafety(row, user);
    if (!safety.safe) {
      safetyIssues.push(`${row.name}: ${safety.reasons.join(" ")}`);
    }
    const lineTotal = row.price * row.quantity;
    subtotal += lineTotal;
    itemCount += row.quantity;
    if (row.prep_minutes > maxPrep) maxPrep = row.prep_minutes;

    return {
      id: row.cart_item_id,
      dish_id: row.id,
      name: row.name,
      veg_type: row.veg_type,
      jain_friendly: row.jain_friendly,
      spice_level: row.spice_level,
      allergens: Array.isArray(row.allergens) ? normalizeAllergenList(row.allergens) : [],
      unit_price: row.price,
      quantity: row.quantity,
      line_total: lineTotal,
      prep_minutes: row.prep_minutes,
      special_note: row.special_note,
      safe_for_user: safety.safe,
      blocked_reasons: safety.reasons,
    };
  });

  const pricing = calculatePricing(subtotal, distanceKm);
  const etaMinutes = calculateEtaMinutes(maxPrep, distanceKm);
  const exceedsDefaultBudget =
    user.defaultBudget !== null && pricing.total > user.defaultBudget;
  const budgetWarning = exceedsDefaultBudget
    ? `Total ₹${pricing.total} exceeds your default budget of ₹${user.defaultBudget}.`
    : null;

  return {
    cart_id: cart.id,
    version: cart.version,
    restaurant: rest
      ? {
          id: rest.id,
          name: rest.name,
          city: rest.city,
          cuisine: rest.cuisine,
          is_open: restOpenState.open,
          distance_km: distanceKm,
          eta_minutes: etaMinutes,
        }
      : null,
    items,
    item_count: itemCount,
    subtotal: pricing.subtotal,
    delivery_fee: pricing.delivery_fee,
    taxes: pricing.taxes,
    total: pricing.total,
    eta_minutes: etaMinutes,
    requires_high_value_confirm: pricing.requires_high_value_confirm,
    exceeds_default_budget: exceedsDefaultBudget,
    budget_warning: budgetWarning,
    safety_ok: safetyIssues.length === 0,
    safety_issues: safetyIssues,
  };
}

export async function viewCart(user: UserProfile): Promise<CartView> {
  return buildCartView({ query }, user, false);
}

export async function addToCart(
  user: UserProfile,
  input: {
    dish_id: string;
    quantity?: number;
    special_note?: string;
    replace_cart?: boolean;
    max_total?: number;
  }
): Promise<CartView> {
  const dishId = input.dish_id?.trim();
  const quantity = input.quantity ?? 1;

  if (!dishId) {
    throw new AppError("VALIDATION_ERROR", "dish_id is required.", 400);
  }
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 50) {
    throw new AppError(
      "VALIDATION_ERROR",
      "quantity must be an integer between 1 and 50.",
      400
    );
  }

  return withTransaction(async (client) => {
    const db = client as unknown as { query: typeof query };
    const dishRes = await db.query<DishRow>(`SELECT * FROM dishes WHERE id = $1`, [dishId]);
    const dish = dishRes.rows[0];
    if (!dish) {
      throw new AppError("NOT_FOUND", `Dish "${dishId}" not found.`, 404);
    }

    const restRes = await db.query<RestaurantRow>(
      `SELECT * FROM restaurants WHERE id = $1`,
      [dish.restaurant_id]
    );
    const rest = restRes.rows[0];
    if (!rest) {
      throw new AppError("NOT_FOUND", `Restaurant "${dish.restaurant_id}" not found.`, 404);
    }

    const restOpenState = isRestaurantEffectivelyOpen(rest.is_open, rest.open_hours);
    if (!restOpenState.open) {
      throw new AppError(
        "RESTAURANT_CLOSED",
        `Cannot add item: "${rest.name}" is currently closed. ${restOpenState.reason ?? ""}`.trim(),
        409,
        { restaurant_id: rest.id, restaurant_name: rest.name, open_hours: rest.open_hours }
      );
    }

    const safety = checkDishSafety(dish, user);
    if (!safety.safe) {
      throw new AppError(
        safety.code ?? "DIET_BLOCKED",
        `Blocked "${dish.name}": ${safety.reasons.join(" ")}`,
        422,
        {
          dish_id: dish.id,
          dish_name: dish.name,
          reasons: safety.reasons,
          matched_allergens: safety.matchedAllergens,
          user_diet: user.diet,
          user_allergens: user.allergens,
        }
      );
    }

    const cart = await ensureCart(db, user.id);

    if (cart.restaurant_id && cart.restaurant_id !== rest.id) {
      if (!input.replace_cart) {
        throw new AppError(
          "MIXED_RESTAURANT_CART",
          "Your cart contains items from another restaurant. Clear it or pass replace_cart: true.",
          409,
          { current_restaurant_id: cart.restaurant_id, requested_restaurant_id: rest.id }
        );
      }
      await db.query(`DELETE FROM cart_items WHERE cart_id = $1`, [cart.id]);
    }

    const existingItem = await db.query<{ quantity: number }>(
      `SELECT quantity FROM cart_items WHERE cart_id = $1 AND dish_id = $2`,
      [cart.id, dish.id]
    );
    const newQty = (existingItem.rows[0]?.quantity ?? 0) + quantity;
    if (newQty > 50) {
      throw new AppError("VALIDATION_ERROR", "Maximum quantity per dish is 50.", 400);
    }

    await db.query(
      `INSERT INTO cart_items (cart_id, dish_id, quantity, special_note)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (cart_id, dish_id)
       DO UPDATE SET quantity = $3, special_note = COALESCE($4, cart_items.special_note), updated_at = NOW()`,
      [cart.id, dish.id, newQty, input.special_note?.trim() || null]
    );

    await db.query(
      `UPDATE carts
       SET restaurant_id = $2, version = version + 1, updated_at = NOW()
       WHERE id = $1`,
      [cart.id, rest.id]
    );

    await voidPendingConfirmations(db, user.id);
    const updatedCart = await buildCartView(db, user, false);
    if (
      input.max_total !== undefined &&
      Number.isFinite(input.max_total) &&
      updatedCart.total > input.max_total
    ) {
      throw new AppError(
        "VALIDATION_ERROR",
        `Adding "${dish.name}" would push cart total to ₹${updatedCart.total}, exceeding your strict cap of ₹${input.max_total}.`,
        422,
        { total: updatedCart.total, max_total: input.max_total }
      );
    }
    return updatedCart;
  });
}

export async function updateCartItemQuantity(
  user: UserProfile,
  input: { dish_id: string; quantity: number }
): Promise<CartView> {
  const dishId = input.dish_id?.trim();
  if (!dishId) {
    throw new AppError("VALIDATION_ERROR", "dish_id is required.", 400);
  }
  if (!Number.isInteger(input.quantity) || input.quantity < 0 || input.quantity > 50) {
    throw new AppError(
      "VALIDATION_ERROR",
      "quantity must be an integer between 0 and 50.",
      400
    );
  }

  return withTransaction(async (client) => {
    const db = client as unknown as { query: typeof query };
    const cart = await ensureCart(db, user.id);

    if (input.quantity === 0) {
      await db.query(`DELETE FROM cart_items WHERE cart_id = $1 AND dish_id = $2`, [
        cart.id,
        dishId,
      ]);
    } else {
      const dishRes = await db.query<DishRow>(`SELECT * FROM dishes WHERE id = $1`, [dishId]);
      const dish = dishRes.rows[0];
      if (!dish) {
        throw new AppError("NOT_FOUND", `Dish "${dishId}" not found.`, 404);
      }
      const safety = checkDishSafety(dish, user);
      if (!safety.safe) {
        throw new AppError(
          safety.code ?? "DIET_BLOCKED",
          `Blocked "${dish.name}": ${safety.reasons.join(" ")}`,
          422,
          { reasons: safety.reasons }
        );
      }

      const upd = await db.query(
        `UPDATE cart_items SET quantity = $3, updated_at = NOW()
         WHERE cart_id = $1 AND dish_id = $2`,
        [cart.id, dishId, input.quantity]
      );
      if (upd.rowCount === 0) {
        throw new AppError("NOT_FOUND", `Dish "${dishId}" is not in your cart.`, 404);
      }
    }

    const remaining = await db.query<{ c: string }>(
      `SELECT COUNT(*)::text AS c FROM cart_items WHERE cart_id = $1`,
      [cart.id]
    );
    const hasItems = Number(remaining.rows[0]?.c ?? 0) > 0;

    await db.query(
      `UPDATE carts
       SET restaurant_id = CASE WHEN $2 THEN restaurant_id ELSE NULL END,
           version = version + 1,
           updated_at = NOW()
       WHERE id = $1`,
      [cart.id, hasItems]
    );

    await voidPendingConfirmations(db, user.id);
    return buildCartView(db, user, false);
  });
}

export async function clearCart(user: UserProfile): Promise<CartView> {
  return withTransaction(async (client) => {
    const db = client as unknown as { query: typeof query };
    const cart = await ensureCart(db, user.id);
    await db.query(`DELETE FROM cart_items WHERE cart_id = $1`, [cart.id]);
    await db.query(
      `UPDATE carts SET restaurant_id = NULL, version = version + 1, updated_at = NOW() WHERE id = $1`,
      [cart.id]
    );
    await voidPendingConfirmations(db, user.id);
    return buildCartView(db, user, false);
  });
}

export async function previewOrder(user: UserProfile): Promise<OrderPreview> {
  return withTransaction(async (client) => {
    const db = client as unknown as { query: typeof query };
    const cart = await buildCartView(db, user, true);

    if (cart.items.length === 0 || !cart.restaurant) {
      throw new AppError("EMPTY_CART", "Your cart is empty. Add dishes before previewing.", 400);
    }

    if (!cart.restaurant.is_open) {
      throw new AppError(
        "RESTAURANT_CLOSED",
        `Cannot preview order: "${cart.restaurant.name}" is currently closed.`,
        409
      );
    }

    if (!cart.safety_ok) {
      throw new AppError(
        "ALLERGEN_BLOCKED",
        `Cart failed safety checks: ${cart.safety_issues.join(" | ")}`,
        422,
        { safety_issues: cart.safety_issues }
      );
    }

    const items = cart.items.map((i) => ({
      dish_id: i.dish_id,
      name: i.name,
      quantity: i.quantity,
      unit_price: i.unit_price,
      line_total: i.line_total,
      allergens: i.allergens,
      veg_type: i.veg_type,
      jain_friendly: i.jain_friendly,
    }));

    const cartHash = computeCartHash({
      userId: user.id,
      cartId: cart.cart_id,
      cartVersion: cart.version,
      restaurantId: cart.restaurant.id,
      deliveryAddress: user.address,
      total: cart.total,
      items,
    });

    // Void previous unused confirmations for this user so only the latest preview is valid
    await db.query(
      `UPDATE order_confirmations
       SET voided_at = NOW()
       WHERE user_id = $1 AND used_at IS NULL AND voided_at IS NULL`,
      [user.id]
    );

    const expiresAt = new Date(Date.now() + CONFIRMATION_TTL_SECONDS * 1000);
    const confRes = await db.query<{ id: string }>(
      `INSERT INTO order_confirmations (
        user_id, cart_id, cart_version, cart_snapshot, cart_hash,
        subtotal, delivery_fee, taxes, total,
        requires_high_value_confirm, delivery_address, expires_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
      RETURNING id`,
      [
        user.id,
        cart.cart_id,
        cart.version,
        JSON.stringify({ restaurant_id: cart.restaurant.id, restaurant_name: cart.restaurant.name, items }),
        cartHash,
        cart.subtotal,
        cart.delivery_fee,
        cart.taxes,
        cart.total,
        cart.requires_high_value_confirm,
        user.address,
        expiresAt,
      ]
    );

    const messageParts: string[] = [];
    if (cart.requires_high_value_confirm) {
      messageParts.push(
        `Total is ₹${cart.total} (above ₹${HIGH_VALUE_THRESHOLD_INR}). Extra confirmation is required: ask the user to explicitly confirm this high-value order before calling place_order with confirm_high_value: true.`
      );
    } else {
      messageParts.push(
        `Preview ready (total ₹${cart.total}, ETA ${cart.eta_minutes} min). Ask the user to confirm before calling place_order with this confirmation_id. Valid for 5 minutes.`
      );
    }
    if (cart.budget_warning) {
      messageParts.push(cart.budget_warning);
    }

    return {
      confirmation_id: confRes.rows[0].id,
      expires_at: expiresAt.toISOString(),
      cart_version: cart.version,
      restaurant_id: cart.restaurant.id,
      restaurant_name: cart.restaurant.name,
      delivery_address: user.address,
      items,
      subtotal: cart.subtotal,
      delivery_fee: cart.delivery_fee,
      taxes: cart.taxes,
      total: cart.total,
      eta_minutes: cart.eta_minutes,
      distance_km: cart.restaurant.distance_km,
      requires_high_value_confirm: cart.requires_high_value_confirm,
      high_value_threshold: HIGH_VALUE_THRESHOLD_INR,
      exceeds_default_budget: cart.exceeds_default_budget,
      budget_warning: cart.budget_warning,
      message: messageParts.join(" "),
    };
  });
}

async function mapOrderRowWithEvents(
  db: { query: typeof query },
  row: {
    id: string;
    order_number: string;
    status: OrderStatus;
    restaurant_id: string;
    restaurant_name: string;
    items: OrderPreview["items"];
    subtotal: number;
    delivery_fee: number;
    taxes: number;
    total: number;
    eta_minutes: number;
    distance_km: string | number;
    delivery_address: string;
    placed_at: Date;
    cancelled_at: Date | null;
  }
): Promise<OrderView> {
  // Simulator: progress active orders based on elapsed time since placed_at
  let currentStatus = row.status;
  if (currentStatus !== "CANCELLED" && currentStatus !== "DELIVERED") {
    const elapsedSeconds = (Date.now() - row.placed_at.getTime()) / 1000;
    const currentIdx = ACTIVE_ORDER_FLOW.indexOf(currentStatus);

    for (const step of SIMULATOR_THRESHOLDS_SECONDS) {
      const stepIdx = ACTIVE_ORDER_FLOW.indexOf(step.status);
      if (stepIdx > currentIdx && elapsedSeconds >= step.afterSeconds) {
        const at = new Date(row.placed_at.getTime() + step.afterSeconds * 1000);
        await db.query(
          `UPDATE orders SET status = $2, updated_at = NOW() WHERE id = $1 AND status = $3`,
          [row.id, step.status, currentStatus]
        );
        await db.query(
          `INSERT INTO order_events (order_id, status, note, created_at)
           VALUES ($1, $2, $3, $4)`,
          [row.id, step.status, step.note, at]
        );
        currentStatus = step.status;
      }
    }
  }

  const eventsRes = await db.query<{
    status: OrderStatus;
    note: string;
    created_at: Date;
  }>(
    `SELECT status, note, created_at FROM order_events WHERE order_id = $1 ORDER BY created_at ASC`,
    [row.id]
  );

  const timeline: OrderEventView[] = eventsRes.rows.map((e) => ({
    status: e.status,
    note: e.note,
    at: e.created_at.toISOString(),
  }));

  return {
    id: row.id,
    order_number: row.order_number,
    status: currentStatus,
    restaurant_id: row.restaurant_id,
    restaurant_name: row.restaurant_name,
    items: row.items,
    subtotal: row.subtotal,
    delivery_fee: row.delivery_fee,
    taxes: row.taxes,
    total: row.total,
    eta_minutes: row.eta_minutes,
    distance_km: Number(row.distance_km),
    delivery_address: row.delivery_address,
    placed_at: row.placed_at.toISOString(),
    cancelled_at: row.cancelled_at ? row.cancelled_at.toISOString() : null,
    timeline,
    can_cancel: ["PLACED", "ACCEPTED", "PREPARING"].includes(currentStatus),
  };
}

export async function placeOrder(
  user: UserProfile,
  input: {
    confirmation_id: string;
    confirm_high_value?: boolean;
    idempotency_key?: string;
  }
): Promise<OrderView> {
  const confirmationId = input.confirmation_id?.trim();
  if (!confirmationId || !UUID_REGEX.test(confirmationId)) {
    throw new AppError(
      "CONFIRMATION_INVALID",
      "A valid confirmation_id from preview_order is required.",
      400
    );
  }

  const idempotencyKey = input.idempotency_key?.trim() || null;

  return withTransaction(async (client) => {
    const db = client as unknown as { query: typeof query };

    // Idempotency shortcut: return existing order if same user + idempotency_key
    if (idempotencyKey) {
      const existingByKey = await db.query<{
        id: string;
        order_number: string;
        status: OrderStatus;
        restaurant_id: string;
        restaurant_name: string;
        items: OrderPreview["items"];
        subtotal: number;
        delivery_fee: number;
        taxes: number;
        total: number;
        eta_minutes: number;
        distance_km: string;
        delivery_address: string;
        placed_at: Date;
        cancelled_at: Date | null;
      }>(
        `SELECT o.*, r.name AS restaurant_name
         FROM orders o
         JOIN restaurants r ON r.id = o.restaurant_id
         WHERE o.user_id = $1 AND o.idempotency_key = $2`,
        [user.id, idempotencyKey]
      );
      if (existingByKey.rows[0]) {
        return mapOrderRowWithEvents(db, existingByKey.rows[0]);
      }
    }

    const confRes = await db.query<{
      id: string;
      user_id: string;
      cart_id: string;
      cart_version: number;
      cart_snapshot: { restaurant_id: string; restaurant_name: string; items: OrderPreview["items"] };
      cart_hash: string;
      subtotal: number;
      delivery_fee: number;
      taxes: number;
      total: number;
      requires_high_value_confirm: boolean;
      delivery_address: string;
      expires_at: Date;
      used_at: Date | null;
      voided_at: Date | null;
    }>(`SELECT * FROM order_confirmations WHERE id = $1 FOR UPDATE`, [confirmationId]);

    const conf = confRes.rows[0];
    if (!conf) {
      throw new AppError("CONFIRMATION_INVALID", "Confirmation ID not found.", 404);
    }

    // Strict per-user isolation on confirmation_id
    if (conf.user_id !== user.id) {
      throw new AppError(
        "FORBIDDEN",
        "This confirmation ID does not belong to the authenticated user.",
        403
      );
    }

    if (conf.used_at) {
      throw new AppError(
        "CONFIRMATION_USED",
        "This confirmation ID has already been used. Run preview_order again for a new order.",
        409
      );
    }

    if (conf.voided_at) {
      throw new AppError(
        "CONFIRMATION_VOIDED",
        "This confirmation ID was invalidated (your cart or profile changed). Run preview_order again.",
        409
      );
    }

    if (conf.expires_at.getTime() <= Date.now()) {
      throw new AppError(
        "CONFIRMATION_EXPIRED",
        "This confirmation ID has expired. Run preview_order again.",
        410
      );
    }

    // Lock and re-verify live cart
    const liveCart = await buildCartView(db, user, true);

    if (liveCart.items.length === 0 || !liveCart.restaurant) {
      throw new AppError(
        "CART_CHANGED",
        "Cart is now empty. Run preview_order again.",
        409
      );
    }

    if (liveCart.version !== conf.cart_version) {
      await db.query(
        `UPDATE order_confirmations SET voided_at = NOW() WHERE id = $1`,
        [conf.id]
      );
      throw new AppError(
        "CART_CHANGED",
        "Cart changed after preview. Run preview_order again.",
        409
      );
    }

    // Re-check restaurant open status at place_order time
    if (!liveCart.restaurant.is_open) {
      throw new AppError(
        "RESTAURANT_CLOSED",
        `Cannot place order: "${liveCart.restaurant.name}" is currently closed.`,
        409
      );
    }

    // Re-check allergen & diet safety at place_order time
    if (!liveCart.safety_ok) {
      throw new AppError(
        "ALLERGEN_BLOCKED",
        `Order blocked by safety checks: ${liveCart.safety_issues.join(" | ")}`,
        422,
        { safety_issues: liveCart.safety_issues }
      );
    }

    const items = liveCart.items.map((i) => ({
      dish_id: i.dish_id,
      name: i.name,
      quantity: i.quantity,
      unit_price: i.unit_price,
      line_total: i.line_total,
      allergens: i.allergens,
      veg_type: i.veg_type,
      jain_friendly: i.jain_friendly,
    }));

    const liveHash = computeCartHash({
      userId: user.id,
      cartId: liveCart.cart_id,
      cartVersion: liveCart.version,
      restaurantId: liveCart.restaurant.id,
      deliveryAddress: user.address,
      total: liveCart.total,
      items,
    });

    if (liveHash !== conf.cart_hash || liveCart.total !== conf.total) {
      await db.query(
        `UPDATE order_confirmations SET voided_at = NOW() WHERE id = $1`,
        [conf.id]
      );
      throw new AppError(
        "CART_CHANGED",
        "Cart contents, price, or delivery address changed after preview. Run preview_order again.",
        409
      );
    }

    // Enforced in code for ALL callers (including external MCP clients!)
    if (liveCart.total > HIGH_VALUE_THRESHOLD_INR && input.confirm_high_value !== true) {
      throw new AppError(
        "HIGH_VALUE_CONFIRMATION_REQUIRED",
        `Order total is ₹${liveCart.total}, which exceeds ₹${HIGH_VALUE_THRESHOLD_INR}. Re-confirm explicitly with confirm_high_value: true to place this order.`,
        409,
        { total: liveCart.total, threshold: HIGH_VALUE_THRESHOLD_INR }
      );
    }

    // Atomically consume confirmation (single-use guard)
    const consumeRes = await db.query(
      `UPDATE order_confirmations
       SET used_at = NOW(), high_value_confirmed = $2
       WHERE id = $1 AND used_at IS NULL AND voided_at IS NULL`,
      [conf.id, input.confirm_high_value === true]
    );
    if (consumeRes.rowCount !== 1) {
      throw new AppError(
        "CONFIRMATION_USED",
        "Confirmation ID was already consumed.",
        409
      );
    }

    const orderNumber = generateOrderNumber();
    const orderRes = await db.query<{
      id: string;
      order_number: string;
      status: OrderStatus;
      restaurant_id: string;
      items: OrderPreview["items"];
      subtotal: number;
      delivery_fee: number;
      taxes: number;
      total: number;
      eta_minutes: number;
      distance_km: string;
      delivery_address: string;
      placed_at: Date;
      cancelled_at: Date | null;
    }>(
      `INSERT INTO orders (
        order_number, user_id, restaurant_id, confirmation_id, idempotency_key,
        status, items, subtotal, delivery_fee, taxes, total,
        eta_minutes, distance_km, delivery_address
      ) VALUES ($1,$2,$3,$4,$5,'PLACED',$6,$7,$8,$9,$10,$11,$12,$13)
      RETURNING *`,
      [
        orderNumber,
        user.id,
        liveCart.restaurant.id,
        conf.id,
        idempotencyKey,
        JSON.stringify(items),
        liveCart.subtotal,
        liveCart.delivery_fee,
        liveCart.taxes,
        liveCart.total,
        liveCart.eta_minutes,
        liveCart.restaurant.distance_km,
        user.address,
      ]
    );

    const order = orderRes.rows[0];
    await db.query(
      `INSERT INTO order_events (order_id, status, note)
       VALUES ($1, 'PLACED', $2)`,
      [
        order.id,
        liveCart.total > HIGH_VALUE_THRESHOLD_INR
          ? `Order placed with ${liveCart.restaurant.name}. High-value order (> ₹${HIGH_VALUE_THRESHOLD_INR}) explicitly re-confirmed.`
          : `Order placed with ${liveCart.restaurant.name}.`,
      ]
    );

    // Empty cart & bump version
    await db.query(`DELETE FROM cart_items WHERE cart_id = $1`, [liveCart.cart_id]);
    await db.query(
      `UPDATE carts SET restaurant_id = NULL, version = version + 1, updated_at = NOW() WHERE id = $1`,
      [liveCart.cart_id]
    );
    await db.query(
      `UPDATE chat_sessions
       SET pending_confirmation_id = NULL,
           pending_total = NULL,
           pending_requires_high_value = FALSE,
           pending_user_approved = FALSE,
           pending_high_value_approved = FALSE,
           updated_at = NOW()
       WHERE user_id = $1`,
      [user.id]
    );

    return mapOrderRowWithEvents(db, {
      ...order,
      restaurant_name: liveCart.restaurant.name,
    });
  });
}

export async function trackOrder(
  user: UserProfile,
  orderIdOrNumber: string
): Promise<OrderView> {
  const key = orderIdOrNumber?.trim();
  if (!key) {
    throw new AppError("VALIDATION_ERROR", "order_id is required.", 400);
  }

  return withTransaction(async (client) => {
    const db = client as unknown as { query: typeof query };
    const res = await db.query<{
      id: string;
      order_number: string;
      status: OrderStatus;
      restaurant_id: string;
      restaurant_name: string;
      items: OrderPreview["items"];
      subtotal: number;
      delivery_fee: number;
      taxes: number;
      total: number;
      eta_minutes: number;
      distance_km: string;
      delivery_address: string;
      placed_at: Date;
      cancelled_at: Date | null;
    }>(
      `SELECT o.*, r.name AS restaurant_name
       FROM orders o
       JOIN restaurants r ON r.id = o.restaurant_id
       WHERE o.user_id = $1 AND (o.id::text = $2 OR o.order_number = $2)`,
      [user.id, key]
    );

    const row = res.rows[0];
    if (!row) {
      throw new AppError("NOT_FOUND", `Order "${key}" not found.`, 404);
    }
    return mapOrderRowWithEvents(db, row);
  });
}

export async function listOrders(user: UserProfile): Promise<OrderView[]> {
  return withTransaction(async (client) => {
    const db = client as unknown as { query: typeof query };
    const res = await db.query<{
      id: string;
      order_number: string;
      status: OrderStatus;
      restaurant_id: string;
      restaurant_name: string;
      items: OrderPreview["items"];
      subtotal: number;
      delivery_fee: number;
      taxes: number;
      total: number;
      eta_minutes: number;
      distance_km: string;
      delivery_address: string;
      placed_at: Date;
      cancelled_at: Date | null;
    }>(
      `SELECT o.*, r.name AS restaurant_name
       FROM orders o
       JOIN restaurants r ON r.id = o.restaurant_id
       WHERE o.user_id = $1
       ORDER BY o.placed_at DESC
       LIMIT 25`,
      [user.id]
    );
    const out: OrderView[] = [];
    for (const row of res.rows) {
      out.push(await mapOrderRowWithEvents(db, row));
    }
    return out;
  });
}

export async function cancelOrder(
  user: UserProfile,
  orderIdOrNumber: string,
  reason?: string
): Promise<OrderView> {
  const key = orderIdOrNumber?.trim();
  if (!key) {
    throw new AppError("VALIDATION_ERROR", "order_id is required.", 400);
  }

  return withTransaction(async (client) => {
    const db = client as unknown as { query: typeof query };
    const res = await db.query<{
      id: string;
      order_number: string;
      status: OrderStatus;
      restaurant_id: string;
      restaurant_name: string;
      items: OrderPreview["items"];
      subtotal: number;
      delivery_fee: number;
      taxes: number;
      total: number;
      eta_minutes: number;
      distance_km: string;
      delivery_address: string;
      placed_at: Date;
      cancelled_at: Date | null;
    }>(
      `SELECT o.*, r.name AS restaurant_name
       FROM orders o
       JOIN restaurants r ON r.id = o.restaurant_id
       WHERE o.user_id = $1 AND (o.id::text = $2 OR o.order_number = $2)
       FOR UPDATE OF o`,
      [user.id, key]
    );

    const row = res.rows[0];
    if (!row) {
      throw new AppError("NOT_FOUND", `Order "${key}" not found.`, 404);
    }

    // Check current simulated status before deciding cancellability
    const current = await mapOrderRowWithEvents(db, row);
    if (!current.can_cancel) {
      throw new AppError(
        "CANNOT_CANCEL",
        `Order ${current.order_number} cannot be cancelled in status "${current.status}".`,
        409
      );
    }

    const cancelledRes = await db.query<{ cancelled_at: Date }>(
      `UPDATE orders
       SET status = 'CANCELLED', cancelled_at = NOW(), updated_at = NOW()
       WHERE id = $1
       RETURNING cancelled_at`,
      [row.id]
    );
    await db.query(
      `INSERT INTO order_events (order_id, status, note)
       VALUES ($1, 'CANCELLED', $2)`,
      [row.id, reason?.trim() ? `Order cancelled: ${reason.trim()}` : "Order cancelled by user."]
    );

    return mapOrderRowWithEvents(db, {
      ...row,
      status: "CANCELLED",
      cancelled_at: cancelledRes.rows[0].cancelled_at,
    });
  });
}
