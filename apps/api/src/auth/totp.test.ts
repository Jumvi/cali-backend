import { describe, expect, it } from "vitest";
import { base32, decryptSecret, encryptSecret, matchTotp, totpAt, totpUri } from "./totp.js";

// Secret et valeurs de l'annexe B de la RFC 6238 (SHA-1, 8 chiffres).
const secret = Buffer.from("12345678901234567890");

describe("TOTP (RFC 6238)", () => {
  it.each([
    [59, "94287082"],
    [1111111109, "07081804"],
    [1111111111, "14050471"],
    [1234567890, "89005924"],
    [2000000000, "69279037"],
    [20000000000, "65353130"],
  ])("t = %i s → %s", (seconds, code) => {
    expect(totpAt(secret, Math.floor(seconds / 30), 8)).toBe(code);
  });

  it("tolère un pas d'écart, pas deux", () => {
    const now = 1_800_000_000_000;
    const step = now / 1000 / 30;
    expect(matchTotp(secret, totpAt(secret, step), now)).toBe(step);
    expect(matchTotp(secret, totpAt(secret, step - 1), now)).toBe(step - 1);
    expect(matchTotp(secret, totpAt(secret, step - 2), now)).toBeNull();
    expect(matchTotp(secret, "12", now)).toBeNull();
  });

  it("encode le secret en base32 (RFC 4648) dans l'URI", () => {
    expect(base32(Buffer.from("foobar"))).toBe("MZXW6YTBOI");
    expect(base32(Buffer.from("fooba"))).toBe("MZXW6YTB");
    expect(totpUri(secret, "CE27-00001")).toBe(
      "otpauth://totp/CaliEnglish%3ACE27-00001?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=CaliEnglish",
    );
  });
});

describe("chiffrement du secret", () => {
  const key = "k".repeat(32);
  it("se déchiffre avec la même clé et le même compte seulement", () => {
    const stored = encryptSecret(secret, key, "user-1");
    expect(decryptSecret(stored, key, "user-1")).toEqual(secret);
    expect(() => decryptSecret(stored, key, "user-2")).toThrow();
    expect(() => decryptSecret(stored, "x".repeat(32), "user-1")).toThrow();
  });
  it("ne produit jamais deux fois le même texte chiffré", () => {
    expect(encryptSecret(secret, key, "u")).not.toBe(encryptSecret(secret, key, "u"));
  });
});
