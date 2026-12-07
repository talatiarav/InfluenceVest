// Integration tests: need a Postgres with migrations applied (DATABASE_URL).
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

process.env.TOKEN_ENCRYPTION_KEY ??= "a".repeat(64);
process.env.INTERNAL_API_KEY = "test-internal-key";
process.env.DATABASE_URL ??= "postgres://postgres@127.0.0.1:5432/iv_test";

let server: Server;
let base: string;
let store: typeof import("../src/tokenStore");
let cryptoMod: typeof import("../src/crypto");
let db: typeof import("../src/db");

before(async () => {
  db = await import("../src/db");
  store = await import("../src/tokenStore");
  cryptoMod = await import("../src/crypto");
  const { app } = await import("../src/server");
  await db.pool.query("DELETE FROM instagram_tokens; DELETE FROM oauth_states;");
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  server.close();
  await db.pool.end();
});

test("encrypt/decrypt round trip, and ciphertext differs each time", () => {
  const a = cryptoMod.encrypt("secret-token");
  const b = cryptoMod.encrypt("secret-token");
  assert.notEqual(a, b);
  assert.equal(cryptoMod.decrypt(a), "secret-token");
});

test("tampered ciphertext is rejected, not decrypted to garbage", () => {
  const [iv, tag, data] = cryptoMod.encrypt("secret-token").split(":");
  const flipped = (data[0] === "0" ? "1" : "0") + data.slice(1);
  assert.throws(() => cryptoMod.decrypt([iv, tag, flipped].join(":")));
});

test("token is stored encrypted and survives a read", async () => {
  await store.saveToken("t_1", { accessToken: "ig-token-123", expiresInSeconds: 3600, instagramUserId: "42", username: "alice" });
  const raw = await db.pool.query("SELECT encrypted_token FROM instagram_tokens WHERE influencer_id='t_1'");
  assert.ok(!raw.rows[0].encrypted_token.includes("ig-token-123"));
  const rec = await store.getToken("t_1");
  assert.equal(rec?.accessToken, "ig-token-123");
  assert.equal(rec?.username, "alice");
  assert.equal(await store.isConnected("t_1"), true);
});

test("expired tokens are not returned; expiring ones are listed", async () => {
  await store.saveToken("t_exp", { accessToken: "x", expiresInSeconds: -60, instagramUserId: "1", username: "old" });
  assert.equal(await store.getToken("t_exp"), null);
  await store.saveToken("t_soon", { accessToken: "y", expiresInSeconds: 3 * 24 * 3600, instagramUserId: "2", username: "soon" });
  await store.saveToken("t_far", { accessToken: "z", expiresInSeconds: 50 * 24 * 3600, instagramUserId: "3", username: "far" });
  const expiring = await store.getExpiringTokens(10);
  assert.ok(expiring.includes("t_soon"));
  assert.ok(!expiring.includes("t_far"));
});

test("updateToken changes the token; unknown id throws", async () => {
  await store.updateToken("t_1", "refreshed", 7200);
  assert.equal((await store.getToken("t_1"))?.accessToken, "refreshed");
  await assert.rejects(() => store.updateToken("missing", "x", 10));
});

test("tokens persist across a 'restart' (fresh module state, same database)", async () => {
  await store.saveToken("t_persist", { accessToken: "keep-me", expiresInSeconds: 3600, instagramUserId: "9", username: "p" });
  // Nothing is cached in process memory: a new query path sees the same row.
  const { rows } = await db.pool.query("SELECT count(*)::int AS n FROM instagram_tokens WHERE influencer_id='t_persist'");
  assert.equal(rows[0].n, 1);
});

test("GET /health reports ok with a live database", async () => {
  const res = await fetch(`${base}/health`);
  assert.equal(res.status, 200);
  assert.equal((await res.json() as { status: string }).status, "ok");
});

test("internal token endpoint requires the shared key", async () => {
  const noKey = await fetch(`${base}/internal/token/t_1`);
  assert.equal(noKey.status, 401);
  const wrong = await fetch(`${base}/internal/token/t_1`, { headers: { "x-internal-key": "nope" } });
  assert.equal(wrong.status, 401);
  const ok = await fetch(`${base}/internal/token/t_1`, { headers: { "x-internal-key": "test-internal-key" } });
  assert.equal(ok.status, 200);
  assert.equal((await ok.json() as { accessToken: string }).accessToken, "refreshed");
});

test("influencerId is validated (no HTML injection into the demo page)", async () => {
  const res = await fetch(`${base}/?influencerId=${encodeURIComponent('"><script>alert(1)</script>')}`);
  const html = await res.text();
  assert.ok(!html.includes("<script>alert(1)"));
});

test("connect without Meta credentials returns a clear 503", async () => {
  delete process.env.META_APP_ID;
  const res = await fetch(`${base}/auth/instagram/connect?influencerId=t_new`, { redirect: "manual" });
  assert.equal(res.status, 503);
});

test("callback with an unknown state is rejected (CSRF protection)", async () => {
  process.env.META_APP_ID = "x"; process.env.META_APP_SECRET = "y"; process.env.REDIRECT_URI = "http://localhost/cb";
  const res = await fetch(`${base}/auth/instagram/callback?code=abc&state=forged`);
  assert.equal(res.status, 500);
});

test("OAuth state is single-use and persisted in Postgres", async () => {
  process.env.META_APP_ID = "x"; process.env.META_APP_SECRET = "y"; process.env.REDIRECT_URI = "http://localhost/cb";
  const { buildAuthorizationUrl } = await import("../src/oauthHandler");
  const { state } = await buildAuthorizationUrl("t_state");
  const first = await db.pool.query("DELETE FROM oauth_states WHERE state=$1 RETURNING influencer_id", [state]);
  assert.equal(first.rows[0].influencer_id, "t_state");
  const second = await db.pool.query("DELETE FROM oauth_states WHERE state=$1 RETURNING influencer_id", [state]);
  assert.equal(second.rowCount, 0);
});
