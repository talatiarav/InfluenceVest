process.env.DATABASE_URL ??= "postgres://postgres@127.0.0.1:5432/iv_test";
delete process.env.ANTHROPIC_API_KEY;

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { aggregateBrandProfile, matchInfluencerToBusiness, scoreBrandFit } from "../src/brand-analyzer/brandAnalyzer";
import type { PostAnalysis, BusinessProfile } from "../src/brand-analyzer/types";
import { DEMO_CREATORS } from "../src/seed-data";

let server: Server;
let base = "";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let dbmod: any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let seedDemoCreators: () => Promise<number>;

const post = (o: Partial<PostAnalysis>): PostAnalysis => ({
  primary_category: "Health & Fitness", secondary_category: "Food & Cooking", aesthetic: "Natural & Earthy",
  likely_audience: "Millennials (25-34)", tone: "Inspirational", content_style: "Lifestyle",
  production_quality: "High-Quality Candid", key_signals: ["a"], confidence: 0.9, ...o,
});

const biz: BusinessProfile = {
  primary_category: "Health & Fitness", aesthetic: "Natural & Earthy",
  likely_audience: "Millennials (25-34)", tone: "Inspirational", secondary_category: "Sustainability & Eco",
};

before(async () => {
  const { app } = await import("../src/server");
  dbmod = await import("../src/db");
  ({ seedDemoCreators } = await import("../src/seed"));
  await dbmod.waitForDatabase();
  await seedDemoCreators();
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(async () => { server.close(); await dbmod.pool.end(); });

test("aggregateBrandProfile picks the most frequent label across posts", () => {
  const p = aggregateBrandProfile([
    post({}), post({}), post({ primary_category: "Food & Cooking" }), null,
  ]);
  assert.equal(p.primary_category, "Health & Fitness");
  assert.equal(p.posts_analyzed, 3);
});

test("aggregateBrandProfile handles all-failed analyses", () => {
  const p = aggregateBrandProfile([null, null]);
  assert.equal(p.primary_category, null);
  assert.equal(p.posts_analyzed, 0);
});

test("scoreBrandFit awards exact weights and totals 100", () => {
  const r = scoreBrandFit(DEMO_CREATORS[0].brand, { ...biz });
  assert.equal(r.max_score, 100);
  assert.equal(r.score, 35 + 25 + 20 + 10 + 10);
});

test("engagement quality scales the fit score", () => {
  const high = matchInfluencerToBusiness({ ...DEMO_CREATORS[0], meta: { profile_built_at: "", posts_analyzed: 1, data_source: "t" } }, biz);
  const low = matchInfluencerToBusiness({
    ...DEMO_CREATORS[0],
    reach: { ...DEMO_CREATORS[0].reach, engagement_quality: "Below Average" },
    meta: { profile_built_at: "", posts_analyzed: 1, data_source: "t" },
  }, biz);
  assert.equal(high.fit_score, 100);
  assert.equal(low.fit_score, 75);
});

test("seeding is idempotent", async () => {
  assert.equal(await seedDemoCreators(), 0);
});

test("GET /creators and /taxonomy", async () => {
  const c = await (await fetch(`${base}/creators`)).json();
  assert.ok(c.length >= 6);
  const t = await (await fetch(`${base}/taxonomy`)).json();
  assert.equal(t.categories.length, 15);
  assert.equal(t.aesthetics.length, 10);
});

test("POST /match ranks the best-fit creator first", async () => {
  const r = await fetch(`${base}/match`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ business: biz }) });
  assert.equal(r.status, 200);
  const m = await r.json();
  assert.equal(m[0].influencer_username, "ava.wellness");
  assert.equal(m[0].fit_score, 100);
  for (let i = 1; i < m.length; i++) assert.ok(m[i - 1].fit_score >= m[i].fit_score);
});

test("POST /match rejects bad input", async () => {
  const r = await fetch(`${base}/match`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ business: { primary_category: "Nope" } }) });
  assert.equal(r.status, 400);
});

test("POST /creators/refresh returns 503 without an Anthropic key", async () => {
  const r = await fetch(`${base}/creators/refresh`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ influencerId: "abc" }) });
  assert.equal(r.status, 503);
});
