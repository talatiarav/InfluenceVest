// db.ts — shared Postgres pool for the OAuth service.
import { Pool } from "pg";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL env var is required");

export const pool = new Pool({ connectionString, max: 10 });

pool.on("error", (err) => console.error("Unexpected Postgres pool error:", err.message));
