import { z } from "zod";

/** Téléphone au format E.164 (+243…). */
export const phoneE164 = z
  .string()
  .regex(/^\+[1-9]\d{7,14}$/, { error: "PHONE_INVALID" })
  .meta({ description: "Téléphone au format international E.164", example: "+243812345678" });

export const emailAddress = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, { error: "EMAIL_INVALID" })
  .pipe(z.email({ error: "EMAIL_INVALID" }))
  .meta({ description: "Adresse e-mail, mise en minuscules", example: "grace@example.com" });

/** Saisie tolérante (« ce27 00042 », « CE2700042 ») ramenée à « CE27-00042 », sinon `null`. */
export function normalizeCaliId(raw: string): string | null {
  const compact = raw.toUpperCase().replace(/[\s-]/g, "");
  // Le tiret n'est remis que si le format est bon.
  const id = compact.replace(/^CE(\d{2})(\d{5,6})$/, "CE$1-$2");
  return id === compact ? null : id;
}

/** Identifiant CALI, demandé à chaque connexion. */
export const caliId = z
  .string()
  .max(20, { error: "IDENTIFIER_INVALID" })
  .transform((raw, ctx) => {
    const id = normalizeCaliId(raw);
    if (id) return id;
    ctx.addIssue({ code: "custom", message: "IDENTIFIER_INVALID" });
    return z.NEVER;
  })
  .meta({
    description: "Identifiant CALI ; minuscules, espaces et tiret oublié acceptés",
    example: "CE27-00042",
  });

const sixDigits = z.string().regex(/^\d{6}$/, { error: "OTP_FORMAT" });
export const otpCode = sixDigits.meta({
  description: "Code à 6 chiffres reçu par SMS ou e-mail, valable 5 minutes",
  example: "482913",
});
const oneTimeToken = z.string().min(20).max(100).meta({
  description: "Jeton à usage unique (étape d'inscription ou lien reçu par e-mail)",
  example: "q3Zk0v8mJY1x5bW7cT2nR9sLpA4dHfGeUoIiKjMwXyE",
});

/** Longueur plutôt que composition imposée (OWASP ASVS 2.1). */
export const newPassword = z
  .string()
  .min(10, { error: "PASSWORD_TOO_SHORT" })
  .max(128, { error: "PASSWORD_TOO_LONG" })
  .meta({ description: "10 à 128 caractères", example: "soleil-fleuve-mangue" });

/** Lettres de toutes les langues, apostrophe, espace, point et tiret. */
export const personName = z
  .string()
  .max(100, { error: "NAME_INVALID" })
  .transform((v) => v.normalize("NFC").replace(/[’ʼ]/g, "'").replace(/\s+/g, " ").trim())
  .pipe(z.string().regex(/^\p{L}[\p{L}\p{M}' .-]{0,49}$/u, { error: "NAME_INVALID" }))
  .meta({ description: "50 caractères au plus, lettres de toutes les langues", example: "Grâce" });

// ───────────── Contact : téléphone OU e-mail ─────────────

const byPhone = z.strictObject({ phone: phoneE164 });
const byEmail = z.strictObject({ email: emailAddress });
export const contactSchema = z.union([byPhone, byEmail]);
export type Contact = z.infer<typeof contactSchema>;

// ───────────── Création de compte ─────────────

export const signupVerifySchema = z.union([
  byPhone.extend({ code: otpCode }),
  byEmail.extend({ code: otpCode }),
]);
export type SignupVerify = z.infer<typeof signupVerifySchema>;

/** `existing` : le contact a déjà un compte, le front propose la connexion. */
export const signupVerifyResponseSchema = z.union([
  z.object({ status: z.literal("verified"), signupToken: z.string() }),
  z.object({ status: z.literal("existing"), identifier: z.string() }),
]);
export type SignupVerifyResponse = z.infer<typeof signupVerifyResponseSchema>;

export const signupCompleteSchema = z.strictObject({
  signupToken: oneTimeToken,
  firstName: personName,
  lastName: personName,
  password: newPassword.optional(),
  /** `parent` : compte sans fiche étudiant, les enfants sont ajoutés ensuite. */
  accountType: z.enum(["student", "parent"]).default("student").meta({
    description: "`student` : la personne suit des cours. `parent` : elle inscrit ses enfants.",
  }),
});
export type SignupComplete = z.infer<typeof signupCompleteSchema>;

/** Réponse de toute ouverture de session ; le jeton est dans le cookie httpOnly. */
export const sessionResponseSchema = z.object({
  identifier: z.string().meta({ example: "CE27-00042" }),
  expiresAt: z.iso.datetime().meta({ description: "Fin de la session (UTC)" }),
});
export type SessionResponse = z.infer<typeof sessionResponseSchema>;

// ───────────── Connexion ─────────────

export const loginCodeSchema = z.strictObject({ identifier: caliId });
export type LoginCode = z.infer<typeof loginCodeSchema>;

export const loginCodeVerifySchema = z.strictObject({ identifier: caliId, code: otpCode });
export type LoginCodeVerify = z.infer<typeof loginCodeVerifySchema>;

export const loginPasswordSchema = z.strictObject({
  identifier: caliId,
  password: z.string().min(1).max(128).meta({ example: "soleil-fleuve-mangue" }),
  /** Obligatoire pour le personnel (erreur TOTP_REQUIRED s'il manque). */
  totp: sixDigits.optional().meta({
    description: "Code de l'application d'authentification (personnel)",
    example: "317204",
  }),
});
export type LoginPassword = z.infer<typeof loginPasswordSchema>;

// ───────────── Mot de passe et e-mail ─────────────

export const passwordForgotSchema = z.strictObject({
  identifier: caliId,
  /** Par défaut : SMS si le compte a un téléphone, sinon e-mail. */
  channel: z.enum(["sms", "email"]).optional().meta({
    description: "Par défaut : SMS si le compte a un téléphone, sinon lien par e-mail",
  }),
});
export type PasswordForgot = z.infer<typeof passwordForgotSchema>;

export const passwordResetSchema = z.union([
  z.strictObject({ token: oneTimeToken, newPassword }),
  z.strictObject({ identifier: caliId, code: otpCode, newPassword }),
]);
export type PasswordReset = z.infer<typeof passwordResetSchema>;

export const passwordChangeSchema = z.strictObject({
  /** Obligatoire si le compte a déjà un mot de passe. */
  currentPassword: z.string().min(1).max(128).optional().meta({
    description: "Obligatoire si le compte a déjà un mot de passe",
    example: "soleil-fleuve-mangue",
  }),
  newPassword,
});
export type PasswordChange = z.infer<typeof passwordChangeSchema>;

export const emailRequestSchema = byEmail;
export type EmailRequest = z.infer<typeof emailRequestSchema>;

export const emailVerifySchema = z.strictObject({ token: oneTimeToken });
export type EmailVerify = z.infer<typeof emailVerifySchema>;
