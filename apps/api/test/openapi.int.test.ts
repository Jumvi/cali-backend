import type { INestApplication } from "@nestjs/common";
import type { OpenAPIObject } from "@nestjs/swagger";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildOpenApi } from "../src/common/openapi.js";
import { APP_CONFIG, type AppConfig } from "../src/config/config.module.js";
import { createTestApp } from "./app.js";

/** Swagger doit suivre chaque changement de route : ce test échoue si une route n'est pas décrite. */
let app: INestApplication;
let document: OpenAPIObject;

function operations() {
  return Object.entries(document.paths).flatMap(([path, item]) =>
    (["get", "post", "put", "patch", "delete"] as const).flatMap((method) => {
      const operation = item[method];
      return operation ? [{ name: `${method.toUpperCase()} ${path}`, method, operation }] : [];
    }),
  );
}

beforeAll(async () => {
  app = await createTestApp();
  document = buildOpenApi(app, app.get<AppConfig>(APP_CONFIG));
});
afterAll(async () => {
  await app.close();
});

describe("documentation OpenAPI", () => {
  it("résume chaque route et décrit sa réponse (@Doc)", () => {
    const missing = operations()
      .filter(({ operation }) => {
        const success = Object.entries(operation.responses).find(([code]) => code.startsWith("2"));
        const described = success?.[0] === "204" || JSON.stringify(success).includes('"schema"');
        return !operation.summary || !described;
      })
      .map((o) => o.name);
    expect(missing).toEqual([]);
  });

  it("annonce un seul code de succès, celui réellement renvoyé", () => {
    for (const { name, operation } of operations()) {
      const codes = Object.keys(operation.responses).filter((c) => c.startsWith("2"));
      expect(codes, name).toHaveLength(1);
    }
  });

  it("décrit les corps de requête à partir des schémas Zod (@ZodBody)", () => {
    const undocumented = operations()
      .filter(({ operation }) => operation.requestBody)
      .filter(
        ({ operation }) =>
          !/"(properties|anyOf|oneOf)"/.test(JSON.stringify(operation.requestBody)),
      )
      .map((o) => o.name);
    expect(undocumented).toEqual([]);
    const body = JSON.stringify(document.paths["/api/v1/auth/login/password"]?.post?.requestBody);
    expect(body).toContain('"identifier"');
    expect(body).toContain('"totp"');
  });

  it("distingue les routes publiques des routes protégées", () => {
    expect(document.paths["/api/v1/auth/login/password"]?.post?.security).toEqual([]);
    expect(document.paths["/api/v1/health"]?.get?.security).toEqual([]);
    expect(document.paths["/api/v1/me"]?.get?.security).toBeUndefined(); // exigence globale
    expect(document.security).toEqual([{ session: [] }]);
  });
});
