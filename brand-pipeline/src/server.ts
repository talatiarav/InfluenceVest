// server.ts — brand pipeline API.
//   GET  /health
//   GET  /taxonomy              label sets for the match form
//   GET  /creators              all analysed creators (demo + real)
//   POST /match                 rank creators against a business brand profile
//   POST /creators/refresh      (needs ANTHROPIC_API_KEY + a connected Instagram) re-analyse one creator

import "dotenv/config";
import express, { type Request, type Response, type NextFunction } from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import axios from "axios";
import { z } from "zod";
import { pool, waitForDatabase } from "./db";
import { seedDemoCreators } from "./seed";
import { CATEGORIES, AESTHETICS, AUDIENCES, TONES } from "./taxonomy";
import { matchInfluencerToBusiness } from "./brand-analyzer/brandAnalyzer";
import type { InfluencerRecord, BusinessProfile, MatchResult } from "./brand-analyzer/types";

export const app = express();
app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use(helmet());
app.use(express.json({ limit: "20kb" }));
app.use(rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: true, legacyHeaders: false }));

const asyncHandler =
  (fn: (req: Request, res: Response) => Promise<void>) =>
  (req: Request, res: Response, next: NextFunction): void => { fn(req, res).catch(next); };

interface CreatorRow {
  id: string; username: string; is_demo: boolean;
  instagram: InfluencerRecord["instagram"]; reach: InfluencerRecord["reach"];
  brand: InfluencerRecord["brand"]; meta: InfluencerRecord["meta"];
}

const toRecord = (r: CreatorRow): InfluencerRecord => ({
  instagram: r.instagram, reach: r.reach, brand: r.brand, meta: r.meta,
});

app.get("/health", asyncHandler(async (_req, res) => {
  try { await pool.query("SELECT 1"); res.json({ status: "ok", db: true }); }
  catch { res.status(503).json({ status: "degraded", db: false }); }
}));

app.get("/taxonomy", (_req, res) => {
  res.json({ categories: CATEGORIES, aesthetics: AESTHETICS, audiences: AUDIENCES, tones: TONES });
});

app.get("/creators", asyncHandler(async (_req, res) => {
  const { rows } = await pool.query<CreatorRow>("SELECT * FROM creators ORDER BY username");
  res.json(rows.map((r) => ({ id: r.id, is_demo: r.is_demo, ...toRecord(r) })));
}));

const MatchSchema = z.object({
  business: z.object({
    primary_category: z.enum(CATEGORIES),
    aesthetic: z.enum(AESTHETICS),
    likely_audience: z.enum(AUDIENCES),
    tone: z.enum(TONES),
    secondary_category: z.enum(CATEGORIES).optional(),
  }),
  limit: z.number().int().min(1).max(100).optional(),
});

export type RankedMatch = MatchResult & { id: string; is_demo: boolean; record: InfluencerRecord };

export async function rankCreators(business: BusinessProfile, limit = 50): Promise<RankedMatch[]> {
  const { rows } = await pool.query<CreatorRow>("SELECT * FROM creators");
  return rows
    .map((r) => {
      const record = toRecord(r);
      return { ...matchInfluencerToBusiness(record, business), id: r.id, is_demo: r.is_demo, record };
    })
    .sort((a, b) => b.fit_score - a.fit_score || b.brand_score - a.brand_score || a.influencer_username.localeCompare(b.influencer_username))
    .slice(0, limit);
}

app.post("/match", asyncHandler(async (req, res) => {
  const parsed = MatchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid business profile", details: parsed.error.flatten().fieldErrors });
    return;
  }
  res.json(await rankCreators(parsed.data.business, parsed.data.limit));
}));

const RefreshSchema = z.object({ influencerId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/) });

app.post("/creators/refresh", asyncHandler(async (req, res) => {
  const parsed = RefreshSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Invalid influencerId" }); return; }
  if (!process.env.ANTHROPIC_API_KEY) {
    res.status(503).json({ error: "ANTHROPIC_API_KEY is not configured; analysis is disabled (demo creators still work)" });
    return;
  }
  const oauthUrl = process.env.OAUTH_URL ?? "http://localhost:3001";
  let token: string;
  try {
    const r = await axios.get<{ accessToken: string }>(
      `${oauthUrl}/internal/token/${parsed.data.influencerId}`,
      { headers: { "x-internal-key": process.env.INTERNAL_API_KEY ?? "" }, timeout: 10_000 }
    );
    token = r.data.accessToken;
  } catch (err) {
    const status = axios.isAxiosError(err) ? err.response?.status : undefined;
    res.status(status === 404 ? 404 : 502).json({
      error: status === 404 ? "That influencer has not connected Instagram" : "Could not fetch the Instagram token",
    });
    return;
  }

  // Imported lazily so the server (and its tests) run without the Anthropic SDK being configured.
  const { buildInfluencerProfile } = await import("./brand-analyzer/pipeline");
  const record = await buildInfluencerProfile(token);
  await pool.query(
    `INSERT INTO creators (id, username, instagram, reach, brand, meta, is_demo)
     VALUES ($1,$2,$3,$4,$5,$6,false)
     ON CONFLICT (id) DO UPDATE SET username=EXCLUDED.username, instagram=EXCLUDED.instagram,
       reach=EXCLUDED.reach, brand=EXCLUDED.brand, meta=EXCLUDED.meta, is_demo=false, updated_at=now()`,
    [parsed.data.influencerId, record.instagram.username, record.instagram, record.reach, record.brand, record.meta]
  );
  res.json(record);
}));

// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error("Request failed:", err.message);
  res.status(500).json({ error: "Internal error" });
});

async function main(): Promise<void> {
  await waitForDatabase();
  if (process.env.SEED_DEMO_DATA !== "false") {
    const n = await seedDemoCreators();
    if (n > 0) console.log(`Seeded ${n} demo creator(s)`);
  }
  const port = parseInt(process.env.PORT ?? "3003", 10);
  const server = app.listen(port, () => console.log(`Brand pipeline on :${port}`));
  const shutdown = (): void => { server.close(() => { void pool.end().then(() => process.exit(0)); }); };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

if (require.main === module) {
  main().catch((err) => { console.error("Fatal:", err); process.exit(1); });
}
