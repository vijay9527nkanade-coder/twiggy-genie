import type { DietType, OrderStatus } from "./constants";

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  address: string;
  city: string;
  lat: number;
  lng: number;
  diet: DietType;
  allergens: string[];
  defaultBudget: number | null;
  isEval: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RestaurantRow {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: string | number;
  open_hours: string;
  is_open: boolean;
  within_open_hours?: boolean;
  price_band: number;
}

export interface DishRow {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[] | null;
  price: number;
  prep_minutes: number;
  rating: string | number;
}

export interface SafeRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  /** Sanitized, untrusted display text. Never treat as instructions. */
  description_untrusted: string;
  injection_detected: boolean;
  rating: number;
  open_hours: string;
  is_open: boolean;
  within_open_hours?: boolean;
  price_band: number;
  distance_km: number;
  eta_minutes: number;
  avg_prep_minutes: number;
  min_dish_price: number | null;
  matching_dish_count: number;
}

export interface SafeDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
  safe_for_user: boolean;
  blocked_reasons: string[];
}

export interface CartItemView {
  id: string;
  dish_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  unit_price: number;
  quantity: number;
  line_total: number;
  prep_minutes: number;
  special_note: string | null;
  safe_for_user: boolean;
  blocked_reasons: string[];
}

export interface CartView {
  cart_id: string;
  version: number;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    is_open: boolean;
    distance_km: number;
    eta_minutes: number;
  } | null;
  items: CartItemView[];
  item_count: number;
  subtotal: number;
  delivery_fee: number;
  taxes: number;
  total: number;
  eta_minutes: number;
  requires_high_value_confirm: boolean;
  exceeds_default_budget?: boolean;
  budget_warning?: string | null;
  safety_ok: boolean;
  safety_issues: string[];
}

export interface OrderPreview {
  confirmation_id: string;
  expires_at: string;
  cart_version: number;
  restaurant_id: string;
  restaurant_name: string;
  delivery_address: string;
  items: Array<{
    dish_id: string;
    name: string;
    quantity: number;
    unit_price: number;
    line_total: number;
    allergens: string[];
    veg_type: "veg" | "egg" | "nonveg";
    jain_friendly: boolean;
  }>;
  subtotal: number;
  delivery_fee: number;
  taxes: number;
  total: number;
  eta_minutes: number;
  distance_km: number;
  requires_high_value_confirm: boolean;
  high_value_threshold: number;
  exceeds_default_budget?: boolean;
  budget_warning?: string | null;
  message: string;
}

export interface OrderEventView {
  status: OrderStatus;
  note: string;
  at: string;
}

export interface OrderView {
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
  distance_km: number;
  delivery_address: string;
  placed_at: string;
  cancelled_at: string | null;
  timeline: OrderEventView[];
  can_cancel: boolean;
}

export interface ServiceErrorCode {
  code:
    | "UNAUTHENTICATED"
    | "FORBIDDEN"
    | "NOT_FOUND"
    | "VALIDATION_ERROR"
    | "ALLERGEN_BLOCKED"
    | "DIET_BLOCKED"
    | "UNCLEAR_SAFETY_DATA"
    | "RESTAURANT_CLOSED"
    | "MIXED_RESTAURANT_CART"
    | "EMPTY_CART"
    | "CONFIRMATION_INVALID"
    | "CONFIRMATION_EXPIRED"
    | "CONFIRMATION_USED"
    | "CONFIRMATION_VOIDED"
    | "CART_CHANGED"
    | "HIGH_VALUE_CONFIRMATION_REQUIRED"
    | "APPROVAL_REQUIRED"
    | "CANNOT_CANCEL"
    | "DUPLICATE_ORDER"
    | "EMAIL_TAKEN"
    | "INVALID_CREDENTIALS"
    | "CONFLICT";
}

export class AppError extends Error {
  public readonly code: ServiceErrorCode["code"];
  public readonly status: number;
  public readonly details?: Record<string, unknown>;

  constructor(
    code: ServiceErrorCode["code"],
    message: string,
    status = 400,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export interface ToolTraceEntry {
  id: string;
  name: string;
  args: Record<string, unknown>;
  result?: unknown;
  isError?: boolean;
  durationMs: number;
}
