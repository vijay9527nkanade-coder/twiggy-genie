import { searchRestaurants } from "@/services/restaurant.service";

export async function GET(request: Request) {
    const url = new URL(request.url);
    const city = url.searchParams.get("city");

    if (!city || !city.trim()) {
        return Response.json(
            { error: "City is required" },
            { status: 400 }
        );
    }

    try {
        const restaurants = await searchRestaurants(city);

        return Response.json({
            count: restaurants.length,
            restaurants: restaurants
        });
    } catch (error) {
        console.error("Restaurant search failed:", error);
        return Response.json(
            { error: "Failed to fetch restaurants" },
            { status: 500 }
        );
    }
}
