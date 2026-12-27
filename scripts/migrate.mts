import { readFileSync } from "node:fs";
import { Pool } from "pg";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("DATABASE_URL is missing");
}

const sql = readFileSync("database/schema.sql", "utf-8").replace(/^\uFEFF/, "");
const pool = new Pool({ connectionString, connectionTimeoutMillis: 15_000 });

try {
  await pool.query(sql);
  const tables = await pool.query<{ table_name: string }>(
    `SELECT table_name
     FROM information_schema.tables
     WHERE table_schema = current_schema()
     ORDER BY table_name`
  );
  console.log("Migration complete. Tables:", tables.rows.map((r) => r.table_name));
} finally {
  await pool.end();
}
