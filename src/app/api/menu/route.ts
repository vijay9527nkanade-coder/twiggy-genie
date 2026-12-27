import { CITY_COORDINATES } from "@/lib/constants";
import { errorResponse } from "@/lib/http";
import { AppError, type UserProfile } from "@/lib/types";
import { requireUserFromRequest } from "@/services/auth.service";
import { getMenuForUser } from "@/services/commerce.service";

function parseNum(value: string | null): number | undefined {
  if (value === null || value.trim() === "") return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

const GUEST_USER: UserProfile = {
  id: "guest",
  email: "guest@local",
  name: "Guest",
  address: CITY_COORDINATES.Bengaluru.defaultAddress,
  city: "Bengaluru",
  lat: CITY_COORDINATES.Bengaluru.lat,
  lng: CITY_COORDINATES.Bengaluru.lng,
  diet: "nonveg",
  allergens: [],
  defaultBudget: null,
  isEval: false,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const restaurantId = url.searchParams.get("restaurant_id");
    if (!restaurantId || !restaurantId.trim()) {
      throw new AppError("VALIDATION_ERROR", "restaurant_id is required.", 400);
    }

    let user: UserProfile;
    try {
      const auth = await requireUserFromRequest(request);
      user = auth.user;
    } catch {
      user = GUEST_USER;
    }

    const menu = await getMenuForUser(user, restaurantId.trim(), {
      onlySafe: url.searchParams.get("only_safe") === "true",
      maxPrice: parseNum(url.searchParams.get("max_price")),
      spiceMin: parseNum(url.searchParams.get("spice_min")),
      spiceMax: parseNum(url.searchParams.get("spice_max")),
      query: url.searchParams.get("query") ?? url.searchParams.get("q") ?? undefined,
      vegOnly: url.searchParams.get("veg") === "true",
      jainOnly: url.searchParams.get("jain") === "true",
    });

    return Response.json({
      restaurant: menu.restaurant,
      count: menu.dishes.length,
      dishes: menu.dishes,
    });
  } catch (error) {
    return errorResponse(error);
  }
}
