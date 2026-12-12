import { createHmac, randomBytes } from "node:crypto";
import type { PrismaClient } from "@cali/db";
import type { NextFunction, Request, Response } from "express";

/** Tout ce que SwaggerModule.setup("api/docs") expose. */
export const DOCS_PATHS = ["/api/docs", "/api/docs-json", "/api/docs-yaml"];

function hashKey(key: string, pepper: string): string {
  return createHmac("sha256", pepper).update(key).digest("hex");
}

/**
 * Ouvre l'accès d'un développeur et renvoie sa clé, une seule fois. Relancé pour la même
 * adresse : remplace la clé (perdue ou compromise) et rouvre un accès retiré.
 */
export async function grantDocsAccess(
  prisma: PrismaClient,
  pepper: string,
  input: { email: string; name: string },
): Promise<string> {
  const key = randomBytes(32).toString("base64url");
  const data = { name: input.name, keyHash: hashKey(key, pepper), revokedAt: null };
  await prisma.$transaction(async (tx) => {
    const access = await tx.docsAccess.upsert({
      where: { email: input.email },
      create: { email: input.email, ...data },
      update: data,
    });
    await tx.auditLog.create({
      data: {
        actorType: "SYSTEM",
        action: "docs_access.granted",
        entity: "docs_access",
        entityId: access.id,
        after: { email: input.email, name: input.name },
      },
    });
  });
  return key;
}

/** Retire l'accès, dès la requête suivante. `false` si l'adresse n'a pas d'accès actif. */
export async function revokeDocsAccess(prisma: PrismaClient, email: string): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const [access] = await tx.docsAccess.updateManyAndReturn({
      where: { email, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (!access) return false;
    await tx.auditLog.create({
      data: {
        actorType: "SYSTEM",
        action: "docs_access.revoked",
        entity: "docs_access",
        entityId: access.id,
        after: { email },
      },
    });
    return true;
  });
}

/**
 * Authentification HTTP Basic (adresse e-mail + clé) : le navigateur affiche lui-même la
 * demande. La base est lue à chaque requête, sans cache, pour qu'un retrait soit immédiat.
 */
export function docsAccessGuard(prisma: PrismaClient, pepper: string) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    res.set("Cache-Control", "no-store");
    const credentials = readBasic(req.get("authorization"));
    if (credentials) {
      const access = await prisma.docsAccess.findUnique({
        where: { keyHash: hashKey(credentials.key, pepper) },
      });
      if (access && !access.revokedAt && access.email === credentials.email) {
        next();
        return;
      }
    }
    res
      .status(401)
      .set("WWW-Authenticate", 'Basic realm="Documentation CaliEnglish", charset="UTF-8"')
      .type("text/plain")
      .send("Documentation réservée aux développeurs de l'équipe CaliEnglish.");
  };
}

function readBasic(header: string | undefined): { email: string; key: string } | null {
  const encoded = /^Basic ([\w+/=-]+)$/i.exec(header ?? "")?.[1];
  if (encoded === undefined) return null;
  const decoded = Buffer.from(encoded, "base64").toString("utf8");
  const separator = decoded.indexOf(":");
  if (separator === -1) return null;
  return {
    email: decoded.slice(0, separator).trim().toLowerCase(),
    key: decoded.slice(separator + 1),
  };
}
