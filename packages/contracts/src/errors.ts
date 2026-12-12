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
  "REFRESH_INVALID",
  "ORDER_EXPIRED",
  "CLASS_FULL",
  "PAYMENT_AMOUNT_MISMATCH",
  "INTERNAL",
] as const;
export type ErrorCode = (typeof errorCodes)[number];
