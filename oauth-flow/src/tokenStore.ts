// tokenStore.ts
// Encrypted Instagram token storage backed by PostgreSQL.
// Same function names as the original in-memory version; they are now async.

import { pool } from "./db";
import { encrypt, decrypt } from "./crypto";
import { TokenRecord, SaveTokenParams } from "./types";

export async function saveToken(influencerId: string, params: SaveTokenParams): Promise<void> {
  const { accessToken, expiresInSeconds, instagramUserId, username } = params;
  const expiresAt = new Date(Date.now() + expiresInSeconds * 1000);

  await pool.query(
    `INSERT INTO instagram_tokens
       (influencer_id, instagram_user_id, username, encrypted_token, expires_at)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (influencer_id) DO UPDATE SET
       instagram_user_id = EXCLUDED.instagram_user_id,
       username          = EXCLUDED.username,
       encrypted_token   = EXCLUDED.encrypted_token,
       expires_at        = EXCLUDED.expires_at,
       connected_at      = now(),
       updated_at        = now()`,
    [influencerId, instagramUserId, username, encrypt(accessToken), expiresAt]
  );
  console.log(`Token saved for @${username}, expires ${expiresAt.toISOString()}`);
}

export async function getToken(influencerId: string): Promise<TokenRecord | null> {
  const { rows } = await pool.query(
    `SELECT encrypted_token, expires_at, instagram_user_id, username, connected_at
       FROM instagram_tokens WHERE influencer_id = $1`,
    [influencerId]
  );
  const row = rows[0];
  if (!row) return null;

  if (new Date(row.expires_at) < new Date()) {
    console.warn(`Token for ${influencerId} has expired`);
    return null;
  }

  return {
    accessToken: decrypt(row.encrypted_token),
    expiresAt: new Date(row.expires_at).toISOString(),
    instagramUserId: row.instagram_user_id,
    username: row.username,
    connectedAt: new Date(row.connected_at).toISOString(),
  };
}

export async function updateToken(
  influencerId: string,
  newAccessToken: string,
  newExpiresInSeconds: number
): Promise<void> {
  const expiresAt = new Date(Date.now() + newExpiresInSeconds * 1000);
  const result = await pool.query(
    `UPDATE instagram_tokens
        SET encrypted_token = $2, expires_at = $3, updated_at = now()
      WHERE influencer_id = $1`,
    [influencerId, encrypt(newAccessToken), expiresAt]
  );
  if (result.rowCount === 0) throw new Error(`No token record found for ${influencerId}`);
  console.log(`Token refreshed for ${influencerId}`);
}

export async function getExpiringTokens(withinDays = 10): Promise<string[]> {
  const { rows } = await pool.query(
    `SELECT influencer_id FROM instagram_tokens
      WHERE expires_at < now() + ($1 || ' days')::interval`,
    [String(withinDays)]
  );
  return rows.map((r) => r.influencer_id as string);
}

export async function deleteToken(influencerId: string): Promise<void> {
  await pool.query("DELETE FROM instagram_tokens WHERE influencer_id = $1", [influencerId]);
  console.log(`Token deleted for ${influencerId}`);
}

export async function isConnected(influencerId: string): Promise<boolean> {
  return (await getToken(influencerId)) !== null;
}
