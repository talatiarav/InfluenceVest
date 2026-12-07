// db.ts — shared Postgres pool for the contract facilitator.
import { Pool } from "pg";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL env var is required");

export const pool = new Pool({ connectionString, max: 10 });
pool.on("error", (err) => console.error("Unexpected Postgres pool error:", err.message));

export async function waitForDatabase(attempts = 30): Promise<void> {
  for (let i = 1; i <= attempts; i++) {
    try {
      await pool.query("SELECT 1");
      return;
    } catch (err) {
      if (i === attempts) throw err;
      console.log(`waiting for database (${i}/${attempts})...`);
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
}

export async function getConfigValue(key: string): Promise<string | null> {
  const { rows } = await pool.query("SELECT value FROM app_config WHERE key = $1", [key]);
  return rows[0]?.value ?? null;
}

export async function setConfigValue(key: string, value: string): Promise<void> {
  await pool.query(
    `INSERT INTO app_config (key, value) VALUES ($1, $2)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    [key, value]
  );
}
