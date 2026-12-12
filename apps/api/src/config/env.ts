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
  JWT_ACCESS_SECRET: secret,
  REFRESH_TOKEN_PEPPER: secret,
  CORS_ORIGINS: z
    .string()
    .default("")
    .transform((v) =>
      v
        .split(",")
        .map((o) => o.trim())
        .filter(Boolean),
    ),
  SMS_PROVIDER: z.enum(["console"]).default("console"),
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    throw new Error(`Configuration invalide :\n${z.prettifyError(parsed.error)}`);
  }
  if (
    parsed.data.NODE_ENV === "production" &&
    /(dev|ci)_only/.test(parsed.data.JWT_ACCESS_SECRET)
  ) {
    throw new Error("Secret de développement interdit en production (JWT_ACCESS_SECRET).");
  }
  if (
    parsed.data.NODE_ENV === "production" &&
    /(dev|ci)_only/.test(parsed.data.REFRESH_TOKEN_PEPPER)
  ) {
    throw new Error("Secret de développement interdit en production (REFRESH_TOKEN_PEPPER).");
  }
  return parsed.data;
}
