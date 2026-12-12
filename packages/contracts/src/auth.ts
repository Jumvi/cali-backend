import { z } from "zod";

/** Téléphone au format E.164 (+243…). */
export const phoneE164 = z.string().regex(/^\+[1-9]\d{7,14}$/, { error: "PHONE_INVALID" });

export const otpRequestSchema = z.strictObject({ phone: phoneE164 });
export type OtpRequest = z.infer<typeof otpRequestSchema>;

export const otpVerifySchema = z.strictObject({
  phone: phoneE164,
  code: z.string().regex(/^\d{6}$/, { error: "OTP_FORMAT" }),
});
export type OtpVerify = z.infer<typeof otpVerifySchema>;

export const tokenResponseSchema = z.object({
  accessToken: z.string(),
  expiresIn: z.number().int().positive(),
});
export type TokenResponse = z.infer<typeof tokenResponseSchema>;
