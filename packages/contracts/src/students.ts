import { z } from "zod";
import { personName } from "./auth.js";
import { roles } from "./roles.js";

const MAX_AGE = 100;

const birthDate = z.iso
  .date({ error: "BIRTH_DATE_INVALID" })
  .refine(
    (value) => {
      const years = (Date.now() - Date.parse(value)) / (365.25 * 24 * 3600 * 1000);
      return years >= 3 && years <= MAX_AGE;
    },
    { error: "BIRTH_DATE_INVALID" },
  )
  .meta({ description: "De 3 à 100 ans", example: "2017-05-03" });
const shortText = (example: string) => z.string().trim().min(1).max(80).meta({ example });

/** Profil progressif : seuls prénom et nom sont demandés au départ. */
const profile = {
  postName: personName,
  birthDate,
  sex: z.enum(["F", "M"]),
  profession: shortText("Infirmière"),
  city: shortText("Kinshasa"),
  commune: shortText("Gombe"),
};

export const studentUpdateSchema = z
  .strictObject({ firstName: personName, lastName: personName, ...profile })
  .partial();
export type StudentUpdate = z.infer<typeof studentUpdateSchema>;

const relationship = z.enum(["mother", "father", "guardian", "other"]);

export const childCreateSchema = z.strictObject({
  firstName: personName,
  lastName: personName,
  relationship,
  ...z.object(profile).partial().shape,
});
export type ChildCreate = z.infer<typeof childCreateSchema>;

// ───────────── Réponses ─────────────

export const studentResponseSchema = z.object({
  id: z.uuid(),
  studentNo: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  postName: z.string().nullable(),
  birthDate: z.iso.date().nullable(),
  sex: z.string().nullable(),
  profession: z.string().nullable(),
  city: z.string().nullable(),
  commune: z.string().nullable(),
});
export type StudentResponse = z.infer<typeof studentResponseSchema>;

export const childResponseSchema = studentResponseSchema.extend({ relationship: z.string() });
export type ChildResponse = z.infer<typeof childResponseSchema>;

export const meResponseSchema = z.object({
  id: z.uuid(),
  identifier: z.string(),
  firstName: z.string().nullable(),
  lastName: z.string().nullable(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  hasPassword: z.boolean(),
  createdAt: z.iso.datetime(),
  roles: z.array(z.object({ role: z.enum(roles), campusId: z.uuid().nullable() })),
  /** Nul pour un compte parent. */
  student: studentResponseSchema.nullable(),
});
export type MeResponse = z.infer<typeof meResponseSchema>;
