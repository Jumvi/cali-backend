import { randomBytes, randomUUID } from "node:crypto";
import { emailAddress, newPassword, personName, staffRoles } from "@cali/contracts";
import { nextCaliId, type PrismaClient } from "@cali/db";
import { z } from "zod";
import { PasswordService } from "../auth/password.service.js";
import { encryptSecret, totpUri } from "../auth/totp.js";

export const staffAccountSchema = z.strictObject({
  email: emailAddress,
  firstName: personName,
  lastName: personName,
  role: z.enum(staffRoles),
  /** Code du campus ; absent = tous les campus. */
  campus: z.string().optional(),
  password: newPassword,
});
export type StaffAccount = z.infer<typeof staffAccountSchema>;

/** Crée un compte du personnel avec son secret TOTP, renvoyé une seule fois. */
export async function createStaffAccount(
  prisma: PrismaClient,
  totpEncKey: string,
  input: StaffAccount,
): Promise<{ identifier: string; totpUri: string }> {
  const id = randomUUID();
  const secret = randomBytes(20);
  const passwordHash = await new PasswordService().hash(input.password);
  const campusId = input.campus
    ? (await prisma.campus.findUniqueOrThrow({ where: { code: input.campus } })).id
    : null;

  const loginId = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        id,
        loginId: await nextCaliId(tx),
        email: input.email,
        firstName: input.firstName,
        lastName: input.lastName,
        passwordHash,
        totpSecretEnc: encryptSecret(secret, totpEncKey, id),
        roles: { create: { role: input.role, campusId } },
      },
    });
    await tx.auditLog.create({
      data: {
        actorType: "SYSTEM",
        action: "staff.created",
        entity: "user",
        entityId: id,
        after: { role: input.role, campus: input.campus ?? null },
      },
    });
    return user.loginId;
  });
  return { identifier: loginId, totpUri: totpUri(secret, loginId) };
}
