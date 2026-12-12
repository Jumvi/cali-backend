import { z } from "zod";

/** Configuration du worker, validée au démarrage. Seul fichier autorisé à lire process.env. */
export const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
  DATABASE_URL: z.url(),
  REDIS_URL: z.url(),
  SMS_PROVIDER: z.enum(["console"]).default("console"),
  SMTP_URL: z.url(),
  MAIL_FROM: z.string().min(3),
});
export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    throw new Error(`Configuration invalide :\n${z.prettifyError(parsed.error)}`);
  }
  // Le fournisseur « console » affiche les codes OTP : interdit en production.
  const devOnlyProviders: readonly string[] = ["console"];
  if (
    parsed.data.NODE_ENV === "production" &&
    devOnlyProviders.includes(parsed.data.SMS_PROVIDER)
  ) {
    throw new Error(
      "SMS_PROVIDER=console est interdit en production : configurer un vrai fournisseur.",
    );
  }
  return parsed.data;
}
