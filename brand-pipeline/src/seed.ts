import { pool } from "./db";
import { DEMO_CREATORS } from "./seed-data";

export { DEMO_CREATORS };

export async function seedDemoCreators(): Promise<number> {
  let n = 0;
  for (const c of DEMO_CREATORS) {
    const meta = { profile_built_at: new Date().toISOString(), posts_analyzed: c.brand.posts_analyzed, data_source: "demo_seed" };
    const r = await pool.query(
      `INSERT INTO creators (id, username, instagram, reach, brand, meta, is_demo)
       VALUES ($1,$2,$3,$4,$5,$6,true)
       ON CONFLICT (id) DO NOTHING`,
      [c.instagram.id, c.instagram.username, c.instagram, c.reach, c.brand, meta]
    );
    n += r.rowCount ?? 0;
  }
  return n;
}
