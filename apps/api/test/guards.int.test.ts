import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SessionService } from "../src/auth/session.service.js";
import { createPrismaClient, nextCaliId, type PrismaClient } from "@cali/db";
import { buildOpenApi } from "../src/common/openapi.js";
import { APP_CONFIG, type AppConfig } from "../src/config/config.module.js";
import { createTestApp } from "./app.js";

/**
 * Protections vérifiées sur TOUTES les routes, lues dans le document OpenAPI :
 * une route ajoutée est couverte sans écrire de test.
 */
let app: INestApplication;
let prisma: PrismaClient;
let cookie: string;

interface Route {
  name: string;
  method: "get" | "post" | "put" | "patch" | "delete";
  url: string;
  isPublic: boolean;
  hasBody: boolean;
  hasParams: boolean;
}

function routes(): Route[] {
  const document = buildOpenApi(app, app.get<AppConfig>(APP_CONFIG));
  return Object.entries(document.paths).flatMap(([path, item]) =>
    (["get", "post", "put", "patch", "delete"] as const).flatMap((method) => {
      const operation = item[method];
      if (!operation) return [];
      return [
        {
          name: `${method.toUpperCase()} ${path}`,
          method,
          url: path.replace(/\{\w+\}/g, "pas-un-uuid"),
          isPublic: operation.security?.length === 0,
          hasBody: operation.requestBody !== undefined,
          hasParams: (operation.parameters?.length ?? 0) > 0,
        },
      ];
    }),
  );
}

const call = (route: Route) =>
  request(app.getHttpServer() as Parameters<typeof request>[0])[route.method](route.url);

beforeAll(async () => {
  app = await createTestApp();
  prisma = createPrismaClient(process.env.TEST_DATABASE_URL ?? "");
  const user = await prisma.$transaction(async (tx) =>
    tx.user.create({
      data: { loginId: await nextCaliId(tx), roles: { create: { role: "STUDENT" } } },
    }),
  );
  const session = await app
    .get(SessionService)
    .create(user.id, "STUDENT", { ip: "test", device: undefined });
  cookie = `cali_session=${session.token}`;
});
afterAll(async () => {
  await prisma.$disconnect();
  await app.close();
});

describe("toutes les routes", () => {
  it("exigent une session, sauf celles déclarées publiques", async () => {
    const protectedRoutes = routes().filter((r) => !r.isPublic);
    expect(protectedRoutes.length).toBeGreaterThan(5);
    for (const route of protectedRoutes) {
      const res = await call(route);
      expect(res.status, route.name).toBe(401);
      expect(res.body.code, route.name).toBe("UNAUTHENTICATED");
    }
  });

  it("refusent une origine étrangère si elles modifient des données", async () => {
    for (const route of routes().filter((r) => r.method !== "get")) {
      const res = await call(route).set("Cookie", cookie).set("Origin", "https://pirate.test");
      expect(res.status, route.name).toBe(403);
    }
  });

  it("refusent un corps ou un paramètre invalide", async () => {
    for (const route of routes().filter((r) => r.hasBody || r.hasParams)) {
      const res = await call(route).set("Cookie", cookie).send({ champInconnu: true });
      expect(res.status, route.name).toBe(400);
      expect(res.body.code, route.name).toBe("VALIDATION_FAILED");
    }
  });
});
