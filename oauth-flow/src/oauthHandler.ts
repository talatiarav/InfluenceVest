// oauthHandler.ts
// Meta OAuth 2.0 flow for Instagram — four steps:
//   1. buildAuthorizationUrl  → redirect influencer to Meta
//   2. handleCallback         → exchange code for short-lived token
//   3. exchangeForLongLived   → 60-day token, store encrypted
//   4. refreshToken           → extend before expiry

import axios from "axios";
import crypto from "crypto";
import { saveToken, updateToken } from "./tokenStore";

import { pool } from "./db";

// Read lazily so the service can boot (and serve /health) without Meta credentials.
// The OAuth routes return a clear error until the three variables are set.
export function metaConfigured(): boolean {
  return Boolean(process.env.META_APP_ID && process.env.META_APP_SECRET && process.env.REDIRECT_URI);
}

function meta(): { META_APP_ID: string; META_APP_SECRET: string; REDIRECT_URI: string } {
  const { META_APP_ID, META_APP_SECRET, REDIRECT_URI } = process.env;
  if (!META_APP_ID || !META_APP_SECRET || !REDIRECT_URI) {
    throw new Error("META_APP_ID, META_APP_SECRET and REDIRECT_URI must be set to use Instagram OAuth");
  }
  return { META_APP_ID, META_APP_SECRET, REDIRECT_URI };
}

const SCOPES = [
  "instagram_business_basic",
  "instagram_business_manage_insights",
].join(",");

interface AuthorizationUrlResult {
  url: string;
  state: string;
}

// ── Step 1 ────────────────────────────────────────────────────────────────────
export async function buildAuthorizationUrl(influencerId: string): Promise<AuthorizationUrlResult> {
  const { META_APP_ID, REDIRECT_URI } = meta();
  const state = crypto.randomBytes(16).toString("hex");

  // CSRF state lives in Postgres so a restart mid-flow doesn't break the callback.
  await pool.query("DELETE FROM oauth_states WHERE created_at < now() - interval '10 minutes'");
  await pool.query("INSERT INTO oauth_states (state, influencer_id) VALUES ($1, $2)", [state, influencerId]);

  const params = new URLSearchParams({
    client_id: META_APP_ID,
    redirect_uri: REDIRECT_URI,
    scope: SCOPES,
    response_type: "code",
    state,
  });

  return {
    url: `https://www.instagram.com/oauth/authorize?${params.toString()}`,
    state,
  };
}

// ── Step 2 ────────────────────────────────────────────────────────────────────
export async function handleCallback(code: string, state: string): Promise<string> {
  const { META_APP_ID, META_APP_SECRET, REDIRECT_URI } = meta();

  // One-time use: DELETE ... RETURNING atomically consumes the state.
  const { rows } = await pool.query(
    `DELETE FROM oauth_states
      WHERE state = $1 AND created_at > now() - interval '10 minutes'
      RETURNING influencer_id`,
    [state]
  );
  if (rows.length === 0) throw new Error("Invalid or expired state token — possible CSRF attempt");
  const influencerId = rows[0].influencer_id as string;

  interface ShortLivedTokenResponse {
    access_token: string;
    user_id: string;
  }

  const tokenResponse = await axios.post<ShortLivedTokenResponse>(
    "https://api.instagram.com/oauth/access_token",
    new URLSearchParams({
      client_id: META_APP_ID,
      client_secret: META_APP_SECRET,
      grant_type: "authorization_code",
      redirect_uri: REDIRECT_URI,
      code,
    }),
    { headers: { "Content-Type": "application/x-www-form-urlencoded" } }
  );

  const { access_token: shortLivedToken, user_id: instagramUserId } = tokenResponse.data;
  await exchangeForLongLivedToken(influencerId, shortLivedToken, instagramUserId);
  return influencerId;
}

// ── Step 3 ────────────────────────────────────────────────────────────────────
async function exchangeForLongLivedToken(
  influencerId: string,
  shortLivedToken: string,
  instagramUserId: string
): Promise<void> {
  const { META_APP_SECRET } = meta();

  interface LongLivedTokenResponse {
    access_token: string;
    expires_in: number;
  }

  const response = await axios.get<LongLivedTokenResponse>(
    "https://graph.instagram.com/access_token",
    {
      params: {
        grant_type: "ig_exchange_token",
        client_secret: META_APP_SECRET,
        access_token: shortLivedToken,
      },
    }
  );

  const { access_token: longLivedToken, expires_in: expiresInSeconds } = response.data;

  const profileResponse = await axios.get<{ username: string }>(
    "https://graph.instagram.com/me",
    { params: { fields: "username", access_token: longLivedToken } }
  );

  await saveToken(influencerId, {
    accessToken: longLivedToken,
    expiresInSeconds,
    instagramUserId,
    username: profileResponse.data.username,
  });

  console.log(`OAuth complete: @${profileResponse.data.username} connected`);
}

// ── Step 4 ────────────────────────────────────────────────────────────────────
export async function refreshToken(
  influencerId: string,
  currentAccessToken: string
): Promise<string> {
  interface RefreshResponse {
    access_token: string;
    expires_in: number;
  }

  const response = await axios.get<RefreshResponse>(
    "https://graph.instagram.com/refresh_access_token",
    { params: { grant_type: "ig_refresh_token", access_token: currentAccessToken } }
  );

  const { access_token: newToken, expires_in: newExpiresInSeconds } = response.data;
  await updateToken(influencerId, newToken, newExpiresInSeconds);
  console.log(`Token refreshed for ${influencerId}`);
  return newToken;
}
