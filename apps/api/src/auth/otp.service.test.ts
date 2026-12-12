import { describe, expect, it } from "vitest";
import { hashOtp } from "./otp.service.js";

describe("hashOtp", () => {
  it("dépend du sel (pas de table arc-en-ciel possible sur 10^6 codes)", () => {
    expect(hashOtp("123456", "a")).not.toBe(hashOtp("123456", "b"));
    expect(hashOtp("123456", "a")).toBe(hashOtp("123456", "a"));
    expect(hashOtp("123456", "a")).toMatch(/^[0-9a-f]{64}$/);
  });
});
