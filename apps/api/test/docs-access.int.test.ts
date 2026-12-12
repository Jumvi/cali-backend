import type { INestApplication } from "@nestjs/common";
import { createPrismaClient, type PrismaClient } from "@cali/db";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { APP_CONFIG, type AppConfig } from "../src/config/config.module.js";
import { grantDocsAccess, revokeDocsAccess } from "../src/docs/docs-access.js";
import { createTestApp } from "./app.js";

/** La documentation n'est lisible que par les développeurs dont l'accès est actif. */
let app: INestApplication;
let prisma: PrismaClient;
let pepper: string;

const PAGES = [
  "/api/docs",
  "/api/docs/",
  "/API/Docs",
  "/api/docs/swagger-ui-init.js",
  "/api/docs/swagger-ui.css",
  "/api/docs-json",
  "/api/docs-yaml",
];
const dev = { email: "dev@cali.test", name: "Grâce Mbala" };

const get = (path: string) =>
  request(app.getHttpServer() as Parameters<typeof request>[0]).get(path);
const statusFor = async (email: string, key: string) =>
  (await get("/api/docs-json").auth(email, key)).status;

beforeAll(async () => {
  app = await createTestApp();
  pepper = app.get<AppConfig>(APP_CONFIG).SESSION_PEPPER;
  prisma = createPrismaClient(process.env.TEST_DATABASE_URL ?? "");
});
afterAll(async () => {
  await prisma.$disconnect();
  await app.close();
});

describe("accès à la documentation développeurs", () => {
  it.each(PAGES)("%s : refusé sans accès, ouvert avec", async (path) => {
    const refused = await get(path);
    expect(refused.status).toBe(401);
    expect(refused.headers["www-authenticate"]).toContain("Basic");
    expect(refused.text).not.toMatch(/swagger|openapi/i);

    const key = await grantDocsAccess(prisma, pepper, dev);
    const granted = await get(path).auth(dev.email, key);
    expect(granted.status).toBe(200);
    expect(granted.headers["cache-control"]).toBe("no-store");
  });

  it("refuse une clé fausse, la clé d'un autre et un en-tête illisible", async () => {
    const key = await grantDocsAccess(prisma, pepper, dev);
    expect(await statusFor(dev.email, "fausse")).toBe(401);
    expect(await statusFor("autre@cali.test", key)).toBe(401);
    for (const header of ["Basic", "Basic !!!", "Basic c2Fucw==", `Bearer ${key}`]) {
      expect((await get("/api/docs-json").set("Authorization", header)).status).toBe(401);
    }
  });

  it("retire l'accès d'un seul développeur, dès la requête suivante", async () => {
    const other = { email: "autre@cali.test", name: "Jean Ilunga" };
    const key = await grantDocsAccess(prisma, pepper, dev);
    const otherKey = await grantDocsAccess(prisma, pepper, other);
    expect(await statusFor(dev.email, key)).toBe(200);

    expect(await revokeDocsAccess(prisma, dev.email)).toBe(true);
    expect(await statusFor(dev.email, key)).toBe(401);
    expect(await statusFor(other.email, otherKey)).toBe(200);
    expect(await revokeDocsAccess(prisma, dev.email)).toBe(false);
  });

  it("rouvrir un accès donne une nouvelle clé et n'annule pas le retrait de l'ancienne", async () => {
    const before = await grantDocsAccess(prisma, pepper, dev);
    await revokeDocsAccess(prisma, dev.email);
    const after = await grantDocsAccess(prisma, pepper, dev);
    expect(await statusFor(dev.email, before)).toBe(401);
    expect(await statusFor(dev.email, after)).toBe(200);
  });

  it("ne stocke pas la clé et journalise ouvertures et retraits", async () => {
    const key = await grantDocsAccess(prisma, pepper, dev);
    await revokeDocsAccess(prisma, dev.email);
    const access = await prisma.docsAccess.findUniqueOrThrow({ where: { email: dev.email } });
    const logs = await prisma.auditLog.findMany({
      where: { entity: "docs_access", entityId: access.id },
      orderBy: { createdAt: "desc" },
      take: 2,
    });
    expect(logs.map((l) => l.action)).toEqual(["docs_access.revoked", "docs_access.granted"]);
    expect(JSON.stringify([access, logs])).not.toContain(key);
  });
});
