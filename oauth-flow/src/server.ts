// server.ts — OAuth service
import "dotenv/config";
import crypto from "crypto";
import express, { NextFunction, Request, Response } from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { pool } from "./db";
import { buildAuthorizationUrl, handleCallback, metaConfigured, refreshToken } from "./oauthHandler";
import { getToken, getExpiringTokens, isConnected, deleteToken } from "./tokenStore";
import { ConnectionStatus } from "./types";

export const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);
app.use(helmet());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: true, legacyHeaders: false }));

const ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;

function validId(value: unknown): value is string {
  return typeof value === "string" && ID_PATTERN.test(value);
}

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

// ── Health ────────────────────────────────────────────────────────────────────
app.get("/health", async (_req: Request, res: Response) => {
  try {
    await pool.query("SELECT 1");
    res.json({ status: "ok", service: "oauth-flow", instagramConfigured: metaConfigured() });
  } catch {
    res.status(503).json({ status: "unavailable", service: "oauth-flow" });
  }
});

// ── Demo UI ───────────────────────────────────────────────────────────────────
app.get("/", async (req: Request, res: Response) => {
  const requested = req.query.influencerId;
  const demoInfluencerId = validId(requested) ? requested : "influencer_001";
  const connected = await isConnected(demoInfluencerId);

  res.send(`<!DOCTYPE html><html><head><title>Connect Instagram</title>
  <style>
    body{font-family:sans-serif;max-width:480px;margin:80px auto;padding:0 20px}
    .btn{display:inline-block;padding:12px 24px;border-radius:8px;font-size:16px;
         cursor:pointer;text-decoration:none;border:none}
    .btn-ig{background:#E1306C;color:white}
    .btn-dc{background:#eee;color:#333}
    .status{padding:12px;border-radius:8px;margin:16px 0}
    .ok{background:#d4edda;color:#155724}
    .no{background:#f8d7da;color:#721c24}
  </style></head><body>
  <h2>Instagram Connection</h2>
  <p>Influencer ID: <code>${demoInfluencerId}</code></p>
  ${metaConfigured() ? "" : `<div class="status no">Instagram OAuth is not configured on this server (META_APP_ID / META_APP_SECRET / REDIRECT_URI).</div>`}
  ${connected
    ? `<div class="status ok">Connected</div>
       <a href="/auth/instagram/status?influencerId=${demoInfluencerId}">View details</a><br><br>
       <form method="POST" action="/auth/instagram/disconnect">
         <input type="hidden" name="influencerId" value="${demoInfluencerId}">
         <button class="btn btn-dc" type="submit">Disconnect</button>
       </form>`
    : `<div class="status no">Not connected</div>
       <a class="btn btn-ig" href="/auth/instagram/connect?influencerId=${demoInfluencerId}">
         Connect Instagram
       </a>`}
  </body></html>`);
});

// ── Connect ───────────────────────────────────────────────────────────────────
app.get("/auth/instagram/connect", async (req: Request, res: Response) => {
  const influencerId = req.query.influencerId;
  if (!validId(influencerId)) return res.status(400).json({ error: "valid influencerId required" });
  if (!metaConfigured()) return res.status(503).json({ error: "Instagram OAuth is not configured on this server" });
  if (await isConnected(influencerId)) return res.redirect("/?already_connected=true");
  const { url } = await buildAuthorizationUrl(influencerId);
  return res.redirect(url);
});

// ── Callback ──────────────────────────────────────────────────────────────────
app.get("/auth/instagram/callback", async (req: Request, res: Response) => {
  const { code, state, error, error_reason, error_description } = req.query as Record<string, string>;

  if (error) {
    console.warn(`OAuth denied: ${error_reason} — ${error_description}`);
    return res.redirect("/?error=denied");
  }

  if (!code || !state) return res.status(400).send("Missing code or state");

  try {
    const influencerId = await handleCallback(code, state);
    return res.redirect(`/?connected=true&influencerId=${encodeURIComponent(influencerId)}`);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    console.error("Callback error:", message);
    return res.status(500).send("OAuth failed. Check the server logs and try again.");
  }
});

// ── Status ────────────────────────────────────────────────────────────────────
app.get("/auth/instagram/status", async (req: Request, res: Response<ConnectionStatus>) => {
  const influencerId = req.query.influencerId;
  if (!validId(influencerId)) return res.status(400).json({ connected: false, influencerId: "" });

  const record = await getToken(influencerId);
  if (!record) return res.json({ connected: false, influencerId });

  return res.json({
    connected: true,
    influencerId,
    username: record.username,
    instagramUserId: record.instagramUserId,
    connectedAt: record.connectedAt,
    tokenExpiresAt: record.expiresAt,
    daysUntilExpiry: Math.floor(
      (new Date(record.expiresAt).getTime() - Date.now()) / (1000 * 60 * 60 * 24)
    ),
  });
});

// ── Disconnect ────────────────────────────────────────────────────────────────
app.post("/auth/instagram/disconnect", async (req: Request, res: Response) => {
  const influencerId = req.body.influencerId ?? req.query.influencerId;
  if (!validId(influencerId)) return res.status(400).json({ error: "valid influencerId required" });

  await deleteToken(influencerId);

  if (req.headers["content-type"]?.includes("application/x-www-form-urlencoded")) {
    return res.redirect("/");
  }
  return res.json({ success: true });
});

// ── Internal: token lookup for the brand pipeline (service-to-service) ────────
// Never exposed through the public reverse proxy. Requires INTERNAL_API_KEY.
app.get("/internal/token/:influencerId", async (req: Request, res: Response) => {
  const key = process.env.INTERNAL_API_KEY;
  const provided = req.header("x-internal-key") ?? "";
  if (!key || !safeEqual(provided, key)) return res.status(401).json({ error: "unauthorized" });

  const { influencerId } = req.params;
  if (!validId(influencerId)) return res.status(400).json({ error: "invalid influencerId" });

  const record = await getToken(influencerId);
  if (!record) return res.status(404).json({ error: "not connected" });
  return res.json({ accessToken: record.accessToken, username: record.username, expiresAt: record.expiresAt });
});

// ── Error handler ─────────────────────────────────────────────────────────────
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error("Unhandled error:", err instanceof Error ? err.message : err);
  res.status(500).json({ error: "internal error" });
});

// ── Token refresh scheduler ───────────────────────────────────────────────────
export async function runTokenRefreshJob(): Promise<void> {
  const expiring = await getExpiringTokens(10);
  if (expiring.length === 0) return;

  console.log(`Refreshing ${expiring.length} expiring token(s)...`);
  for (const influencerId of expiring) {
    const record = await getToken(influencerId);
    if (!record) continue;
    try {
      await refreshToken(influencerId, record.accessToken);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      console.error(`Failed to refresh token for ${influencerId}: ${message}`);
    }
  }
}

if (require.main === module) {
  const PORT = parseInt(process.env.PORT ?? "3000", 10);
  const server = app.listen(PORT, () => console.log(`OAuth service running at http://localhost:${PORT}`));

  const timer = setInterval(() => { void runTokenRefreshJob().catch((e) => console.error(e)); }, 24 * 60 * 60 * 1000);
  void runTokenRefreshJob().catch((e) => console.error("Initial refresh failed:", e));

  const shutdown = (): void => {
    clearInterval(timer);
    server.close(() => { void pool.end().finally(() => process.exit(0)); });
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}
