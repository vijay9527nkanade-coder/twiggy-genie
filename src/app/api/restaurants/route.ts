import { CITY_COORDINATES } from "@/lib/constants";
import { errorResponse } from "@/lib/http";
import type { UserProfile } from "@/lib/types";
import { requireUserFromRequest } from "@/services/auth.service";
import { searchRestaurantsForUser } from "@/services/commerce.service";

function parseNum(value: string | null): number | undefined {
  if (value === null || value.trim() === "") return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

function buildGuestProfile(cityParam: string | null): UserProfile {
  const matched =
    cityParam &&
    Object.keys(CITY_COORDINATES).find(
      (c) => c.toLowerCase() === cityParam.trim().toLowerCase()
    );
  const city = matched ?? "Bengaluru";
  const coords = CITY_COORDINATES[city];
  return {
    id: "guest",
    email: "guest@local",
    name: "Guest",
    address: coords.defaultAddress,
    city,
    lat: coords.lat,
    lng: coords.lng,
    diet: "nonveg",
    allergens: [],
    defaultBudget: null,
    isEval: false,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const cityParam = url.searchParams.get("city");
    let user: UserProfile;
    try {
      const auth = await requireUserFromRequest(request);
      user = auth.user;
    } catch {
      user = buildGuestProfile(cityParam);
    }

    const restaurants = await searchRestaurantsForUser(user, {
      city: cityParam ?? undefined,
      cuisine: url.searchParams.get("cuisine") ?? undefined,
      query: url.searchParams.get("query") ?? url.searchParams.get("q") ?? undefined,
      maxPrice: parseNum(url.searchParams.get("max_price")),
      minRating: parseNum(url.searchParams.get("min_rating")),
      maxEtaMinutes: parseNum(url.searchParams.get("max_eta")),
      spiceMin: parseNum(url.searchParams.get("spice_min")),
      spiceMax: parseNum(url.searchParams.get("spice_max")),
      vegOnly: url.searchParams.get("veg") === "true",
      jainOnly: url.searchParams.get("jain") === "true",
      openOnly: url.searchParams.get("open_only") === "true",
      limit: parseNum(url.searchParams.get("limit")),
    });

    return Response.json({
      count: restaurants.length,
      city: cityParam ?? user.city,
      restaurants,
    });
  } catch (error) {
    return errorResponse(error);
  }
}
