import { describe, expect, it } from "vitest";
import { loadEnv } from "./env.js";

const base = {
  DATABASE_URL: "postgresql://u:p@localhost:5432/db",
  REDIS_URL: "redis://localhost:6379",
  JWT_ACCESS_SECRET: "a".repeat(32),
  REFRESH_TOKEN_PEPPER: "b".repeat(32),
};

describe("loadEnv", () => {
  it("applique les valeurs par défaut", () => {
    const env = loadEnv(base);
    expect(env).toMatchObject({ NODE_ENV: "development", PORT: 4000, CORS_ORIGINS: [] });
  });

  it("découpe les origines CORS", () => {
    expect(loadEnv({ ...base, CORS_ORIGINS: "http://a.test, http://b.test" }).CORS_ORIGINS).toEqual(
      ["http://a.test", "http://b.test"],
    );
  });

  it("refuse un secret trop court", () => {
    expect(() => loadEnv({ ...base, JWT_ACCESS_SECRET: "court" })).toThrow(/JWT_ACCESS_SECRET/);
  });

  it("refuse une URL de base manquante", () => {
    expect(() => loadEnv({ ...base, DATABASE_URL: undefined })).toThrow(/DATABASE_URL/);
  });

  it.each(["JWT_ACCESS_SECRET", "REFRESH_TOKEN_PEPPER"])(
    "refuse un secret de dev en production (%s)",
    (key) => {
      expect(() =>
        loadEnv({ ...base, NODE_ENV: "production", [key]: "dev_only_".padEnd(40, "x") }),
      ).toThrow(key);
    },
  );
});
