// crypto.ts — AES-256-GCM encryption for Instagram access tokens at rest.
//
// TOKEN_ENCRYPTION_KEY must be 32 random bytes, hex-encoded (64 hex chars):
//   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
//
// Stored format: "<iv hex>:<auth tag hex>:<ciphertext hex>". GCM authenticates the
// ciphertext, so a tampered or wrong-key value fails to decrypt instead of returning garbage.

import crypto from "crypto";

function loadKey(): Buffer {
  const hex = process.env.TOKEN_ENCRYPTION_KEY;
  if (!hex || !/^[0-9a-fA-F]{64}$/.test(hex)) {
    throw new Error(
      "TOKEN_ENCRYPTION_KEY must be 64 hex characters (32 bytes). Generate one with:\n" +
      "  node -e \"console.log(require('crypto').randomBytes(32).toString('hex'))\""
    );
  }
  return Buffer.from(hex, "hex");
}

export function encrypt(plaintext: string): string {
  const key = loadKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv.toString("hex"), tag.toString("hex"), ciphertext.toString("hex")].join(":");
}

export function decrypt(stored: string): string {
  const key = loadKey();
  const parts = stored.split(":");
  if (parts.length !== 3) throw new Error("Malformed encrypted token");
  const [ivHex, tagHex, dataHex] = parts;
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(ivHex, "hex"));
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  return Buffer.concat([decipher.update(Buffer.from(dataHex, "hex")), decipher.final()]).toString("utf8");
}
