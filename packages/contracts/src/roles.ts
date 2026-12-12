/** Les huit rôles (dossier §9), cumulables. Mêmes valeurs que l'enum Prisma `Role`. */
export const roles = [
  "STUDENT",
  "TEACHER",
  "EVALUATOR",
  "ENROLLMENT",
  "FINANCE",
  "COMPANY",
  "MANAGEMENT",
  "ADMIN",
] as const;
export type Role = (typeof roles)[number];

/** Rôles du personnel CALI : mot de passe Argon2id + TOTP obligatoires. */
export const staffRoles = [
  "ENROLLMENT",
  "FINANCE",
  "MANAGEMENT",
  "ADMIN",
] as const satisfies readonly Role[];

export function isStaffRole(role: Role): boolean {
  return (staffRoles as readonly Role[]).includes(role);
}
