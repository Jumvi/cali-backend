import { describe, expect, it } from "vitest";
import {
  contactSchema,
  loginPasswordSchema,
  normalizeCaliId,
  passwordResetSchema,
  personName,
  signupCompleteSchema,
} from "./auth.js";
import { isStaffRole } from "./roles.js";
import { childCreateSchema } from "./students.js";

describe("identifiant CALI", () => {
  it.each(["CE27-00042", "ce27-00042", "ce2700042", " CE27 00042 "])("normalise « %s »", (raw) => {
    expect(normalizeCaliId(raw)).toBe("CE27-00042");
  });
  it("accepte 6 chiffres au-delà de 99 999 comptes par an", () => {
    expect(normalizeCaliId("CE27-100000")).toBe("CE27-100000");
  });
  it.each(["CE27-0042", "CE-2027-00042", "27-00042", "", "CE27-00042x", "+243812345678"])(
    "refuse « %s »",
    (raw) => {
      expect(normalizeCaliId(raw)).toBeNull();
      expect(loginPasswordSchema.safeParse({ identifier: raw, password: "x" }).success).toBe(false);
    },
  );
});

describe("contact", () => {
  it.each(["+243812345678", "+33612345678"])("accepte %s", (phone) => {
    expect(contactSchema.safeParse({ phone }).success).toBe(true);
  });
  it.each(["0812345678", "+0812345678", "+243", "243812345678", "+24381234567890123"])(
    "refuse %s",
    (phone) => {
      expect(contactSchema.safeParse({ phone }).success).toBe(false);
    },
  );
  it("met l'e-mail en minuscules", () => {
    expect(contactSchema.parse({ email: " Grace@Example.TEST " })).toEqual({
      email: "grace@example.test",
    });
  });
  it("refuse un champ inattendu ou deux contacts à la fois", () => {
    const phone = "+243812345678";
    expect(contactSchema.safeParse({ phone, role: "ADMIN" }).success).toBe(false);
    expect(contactSchema.safeParse({ phone, email: "a@b.test" }).success).toBe(false);
  });
});

describe("création de compte", () => {
  const base = { signupToken: "t".repeat(43), firstName: "Grâce", lastName: "M’Bala" };
  it("rend le mot de passe facultatif et unifie les apostrophes", () => {
    expect(signupCompleteSchema.parse(base)).toMatchObject({
      lastName: "M'Bala",
      accountType: "student",
    });
  });
  it("refuse un mot de passe de moins de 10 caractères", () => {
    expect(signupCompleteSchema.safeParse({ ...base, password: "court" }).success).toBe(false);
  });
  it.each(["", "  ", "<b>", "123"])("refuse le nom « %s »", (name) => {
    expect(personName.safeParse(name).success).toBe(false);
  });
  it("vérifie la date de naissance d'un enfant", () => {
    const child = { firstName: "Léa", lastName: "Mbala", relationship: "mother" };
    expect(childCreateSchema.safeParse({ ...child, birthDate: "2017-05-03" }).success).toBe(true);
    expect(childCreateSchema.safeParse({ ...child, birthDate: "2017-02-31" }).success).toBe(false);
    expect(childCreateSchema.safeParse({ ...child, birthDate: "2999-01-01" }).success).toBe(false);
  });
});

it("réinitialise par lien OU par code, pas les deux", () => {
  const newPassword = "nouveau-mot-de-passe";
  const token = "t".repeat(43);
  const byCode = { identifier: "CE27-00042", code: "123456" };
  expect(passwordResetSchema.safeParse({ token, newPassword }).success).toBe(true);
  expect(passwordResetSchema.safeParse({ ...byCode, newPassword }).success).toBe(true);
  expect(passwordResetSchema.safeParse({ ...byCode, token, newPassword }).success).toBe(false);
});

it("distingue le personnel", () => {
  expect(isStaffRole("ADMIN")).toBe(true);
  expect(isStaffRole("STUDENT")).toBe(false);
});
