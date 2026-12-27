import { getMenu } from "@/services/restaurant.service";

export async function GET(request: Request) {
    const url = new URL(request.url);
    const restaurantId = url.searchParams.get("restaurant_id");

    if (!restaurantId || !restaurantId.trim()) {
        return Response.json(
            { error: "Restaurant ID is required" },
            { status: 400 }
        );
    }

    try {
        const dishes = await getMenu(restaurantId.trim());

        return Response.json({
            count: dishes.length,
            dishes: dishes
        });
    } catch (error) {
        console.error("Menu fetch failed:", error);

        return Response.json(
            { error: "Failed to fetch menu" },
            { status: 500 }
        );
    }
}