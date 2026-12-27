import { pool } from "@/lib/db";

export async function GET() { 
    try {
        const result = await pool.query("SELECT 1 AS connected");

        return Response.json({
            status: "ok",
            database: result.rows[0]
        });
    } catch {
        return Response.json({
            status: "error",
            database: "disconnected"
        }, { status: 503 });
    }
}