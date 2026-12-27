import { readFileSync } from "node:fs";
import { Pool } from "pg";

const restaurants = JSON.parse(
    readFileSync("data/restaurants.json", "utf-8")
);

const dishes = JSON.parse(
    readFileSync("data/dishes.json", "utf-8")
);

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
    throw new Error("DATABASE_URL is missing");
}

const pool = new Pool({ connectionString });

try {
    const restaurantResult = await pool.query(
        `INSERT INTO restaurants
         SELECT * FROM jsonb_populate_recordset(NULL::restaurants, $1::jsonb)
         ON CONFLICT (id) DO NOTHING`,
        [JSON.stringify(restaurants)]
    );

    const dishResult = await pool.query(
        `INSERT INTO dishes
         SELECT * FROM jsonb_populate_recordset(NULL::dishes, $1::jsonb)
         ON CONFLICT (id) DO NOTHING`,
        [JSON.stringify(dishes)]
    );

    console.log("Restaurants inserted:", restaurantResult.rowCount);
    console.log("Dishes inserted:", dishResult.rowCount);

} finally {
    await pool.end();
}