/**
 * Codes métier STABLES des erreurs (RFC 9457, champ `code`). Le front s'appuie
 * dessus : ne jamais renommer un code existant, seulement en ajouter.
 */
export const errorCodes = [
  "VALIDATION_FAILED",
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "NOT_FOUND",
  "RATE_LIMITED",
  "OTP_INVALID",
  "OTP_EXPIRED",
  "REFRESH_INVALID", // plus émis depuis les sessions en cookie, conservé par stabilité
  "CREDENTIALS_INVALID",
  "TOTP_REQUIRED",
  "TOKEN_INVALID",
  "CONTACT_TAKEN",
  "ORDER_EXPIRED",
  "CLASS_FULL",
  "PAYMENT_AMOUNT_MISMATCH",
  "INTERNAL",
] as const;
export type ErrorCode = (typeof errorCodes)[number];
