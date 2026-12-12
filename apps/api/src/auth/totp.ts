import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  hkdfSync,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

/** TOTP (RFC 6238) : SHA-1, 6 chiffres, 30 s, compatible avec les applications courantes. */
export const TOTP_STEP_SEC = 30;
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function totpAt(secret: Buffer, step: number, digits = 6): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac("sha1", secret).update(counter).digest();
  const offset = mac.readUInt8(mac.length - 1) & 0x0f;
  const value = (mac.readUInt32BE(offset) & 0x7fffffff) % 10 ** digits;
  return String(value).padStart(digits, "0");
}

/** Pas de temps correspondant au code (tolérance d'un pas), sinon `null`. */
export function matchTotp(secret: Buffer, code: string, nowMs = Date.now()): number | null {
  const current = Math.floor(nowMs / 1000 / TOTP_STEP_SEC);
  const given = Buffer.from(code);
  let matched: number | null = null;
  for (const step of [current - 1, current, current + 1]) {
    const expected = Buffer.from(totpAt(secret, step));
    if (expected.length === given.length && timingSafeEqual(expected, given)) matched = step;
  }
  return matched;
}

export function base32(data: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of data) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32.charAt((value >>> (bits - 5)) & 31);
      bits -= 5;
    }
    value &= (1 << bits) - 1;
  }
  return bits > 0 ? out + BASE32.charAt((value << (5 - bits)) & 31) : out;
}

/** Adresse à ajouter dans l'application d'authentification (affichée une seule fois). */
export function totpUri(secret: Buffer, account: string): string {
  const label = encodeURIComponent(`CaliEnglish:${account}`);
  return `otpauth://totp/${label}?secret=${base32(secret)}&issuer=CaliEnglish`;
}

// ───────────── Chiffrement du secret (AES-256-GCM, lié au compte) ─────────────

const IV_BYTES = 12;
const TAG_BYTES = 16;

function encryptionKey(master: string): Buffer {
  return Buffer.from(hkdfSync("sha256", master, "", "cali/totp-secret/v1", 32));
}

export function encryptSecret(secret: Buffer, master: string, userId: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(master), iv);
  cipher.setAAD(Buffer.from(userId));
  const body = Buffer.concat([cipher.update(secret), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}

export function decryptSecret(stored: string, master: string, userId: string): Buffer {
  const raw = Buffer.from(stored, "base64url");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    encryptionKey(master),
    raw.subarray(0, IV_BYTES),
    { authTagLength: TAG_BYTES },
  );
  decipher.setAAD(Buffer.from(userId));
  decipher.setAuthTag(raw.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
  return Buffer.concat([decipher.update(raw.subarray(IV_BYTES + TAG_BYTES)), decipher.final()]);
}
