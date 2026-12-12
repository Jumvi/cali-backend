import { readFileSync } from "node:fs";
import type { INestApplication } from "@nestjs/common";
import { afterAll, beforeAll, expect, it } from "vitest";
import { buildOpenApi } from "../src/common/openapi.js";
import { APP_CONFIG, type AppConfig } from "../src/config/config.module.js";
import { createTestApp } from "./app.js";
import { type Observed, RECORD_FILE } from "./record-file.js";

/**
 * Compare Swagger à ce que les autres fichiers ont réellement observé, dans les deux sens.
 * Exécuté en dernier (ordre alphabétique) ; n'a de sens qu'avec la suite complète.
 */
let app: INestApplication;
let documented: Set<string>;
let observed: Set<string>;

beforeAll(async () => {
  app = await createTestApp();
  documented = new Set();
  const document = buildOpenApi(app, app.get<AppConfig>(APP_CONFIG));
  for (const [path, item] of Object.entries(document.paths)) {
    for (const method of ["get", "post", "put", "patch", "delete"] as const) {
      for (const [status, response] of Object.entries(item[method]?.responses ?? {})) {
        const route = `${method.toUpperCase()} ${path} → ${status}`;
        const codes = errorCodesOf(response);
        if (codes.length === 0) documented.add(route);
        for (const code of codes) documented.add(`${route} ${code}`);
      }
    }
  }
  observed = new Set(
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- chemin constant (record-file.ts)
    readFileSync(RECORD_FILE, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as Observed)
      .map((o) => `${o.route} → ${String(o.status)}${o.code ? ` ${o.code}` : ""}`),
  );
});
afterAll(async () => {
  await app.close();
});

function errorCodesOf(response: unknown): string[] {
  const content = (response as { content?: Record<string, { schema: unknown }> }).content;
  const schema = content?.["application/problem+json"]?.schema as
    { properties: { code: { enum: string[] } } } | undefined;
  return schema?.properties.code.enum ?? [];
}

it("chaque réponse documentée dans Swagger est déclenchée par un test", () => {
  expect([...documented].filter((r) => !observed.has(r)).sort()).toEqual([]);
});

it("chaque réponse observée est documentée dans Swagger", () => {
  expect([...observed].filter((r) => !documented.has(r)).sort()).toEqual([]);
});
