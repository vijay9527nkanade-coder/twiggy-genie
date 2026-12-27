import { pool } from "@/lib/db";

export async function searchRestaurants(city: string) {
    const result = await pool.query(
        `SELECT id, name, city, cuisine, rating, is_open, price_band
         FROM restaurants
         WHERE LOWER(city) = LOWER($1)
         ORDER BY rating DESC, id`,
        [city.trim()]
    );

    return result.rows;
}
export async function getMenu(restaurantId: string) {
    const result = await pool.query(
        `SELECT id, restaurant_id, name, veg_type, jain_friendly,
                spice_level, allergens, price, prep_minutes, rating
         FROM dishes
         WHERE restaurant_id = $1
         ORDER BY id`,
        [restaurantId]
    );

    return result.rows;
}
