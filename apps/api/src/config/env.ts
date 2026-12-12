import { z } from "zod";

/**
 * Configuration validée au démarrage : une variable manquante ou invalide arrête
 * le processus avant d'accepter la moindre requête. Seul fichier autorisé à lire
 * process.env (règle ESLint).
 */
const secret = z.string().min(32, { error: "32 caractères minimum (openssl rand -hex 32)" });

export const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
  DATABASE_URL: z.url(),
  REDIS_URL: z.url(),
  /** Clé HMAC des jetons stockés (sessions, liens à usage unique). */
  SESSION_PEPPER: secret,
  /** Chiffrement des secrets TOTP du personnel. La changer oblige à les réenrôler. */
  TOTP_ENC_KEY: secret,
  /** Site public, cible des liens envoyés par e-mail. */
  PUBLIC_WEB_URL: z.url().default("http://localhost:3000"),
  /** Connexions par minute et par IP. Les abonnés mobiles partagent souvent une même IP. */
  LOGIN_MAX_PER_MIN_IP: z.coerce.number().int().positive().default(5),
  CORS_ORIGINS: z
    .string()
    .default("")
    .transform((v) =>
      v
        .split(",")
        .map((o) => o.trim())
        .filter(Boolean),
    ),
  /** Documentation développeurs (/api/docs). Absent : active partout sauf en production. */
  API_DOCS_ENABLED: z.stringbool().optional(),
  SMS_PROVIDER: z.enum(["console"]).default("console"),
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    throw new Error(`Configuration invalide :\n${z.prettifyError(parsed.error)}`);
  }
  if (parsed.data.NODE_ENV === "production") {
    for (const key of ["SESSION_PEPPER", "TOTP_ENC_KEY"] as const) {
      if (/(dev|ci)_only/.test(parsed.data[key])) {
        throw new Error(`Secret de développement interdit en production (${key}).`);
      }
    }
    if (!parsed.data.PUBLIC_WEB_URL.startsWith("https://")) {
      throw new Error("PUBLIC_WEB_URL doit être en https en production.");
    }
  }
  return parsed.data;
}
