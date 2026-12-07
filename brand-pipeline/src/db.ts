import { Pool } from "pg";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL env var is required");

export const pool = new Pool({ connectionString, max: 10 });
pool.on("error", (err) => console.error("Unexpected Postgres pool error:", err.message));

export async function waitForDatabase(attempts = 30): Promise<void> {
  for (let i = 1; i <= attempts; i++) {
    try { await pool.query("SELECT 1"); return; }
    catch (err) {
      if (i === attempts) throw err;
      console.log(`waiting for database (${i}/${attempts})...`);
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
}
