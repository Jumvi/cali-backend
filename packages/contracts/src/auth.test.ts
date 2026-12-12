import { describe, expect, it } from "vitest";
import { otpRequestSchema, otpVerifySchema } from "./auth.js";
import { isStaffRole } from "./roles.js";

describe("schémas d'authentification", () => {
  it.each(["+243812345678", "+33612345678"])("accepte %s", (phone) => {
    expect(otpRequestSchema.safeParse({ phone }).success).toBe(true);
  });

  it.each(["0812345678", "+0812345678", "+243", "243812345678", "+24381234567890123"])(
    "refuse %s",
    (phone) => {
      expect(otpRequestSchema.safeParse({ phone }).success).toBe(false);
    },
  );

  it("refuse un champ inattendu", () => {
    expect(otpRequestSchema.safeParse({ phone: "+243812345678", role: "ADMIN" }).success).toBe(
      false,
    );
  });

  it.each(["12345", "1234567", "12345a"])("refuse le code %s", (code) => {
    expect(otpVerifySchema.safeParse({ phone: "+243812345678", code }).success).toBe(false);
  });

  it("distingue le personnel", () => {
    expect(isStaffRole("ADMIN")).toBe(true);
    expect(isStaffRole("STUDENT")).toBe(false);
  });
});
