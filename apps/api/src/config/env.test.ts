import { describe, expect, it } from "vitest";
import { loadEnv } from "./env.js";

const base = {
  DATABASE_URL: "postgresql://u:p@localhost:5432/db",
  REDIS_URL: "redis://localhost:6379",
  SESSION_PEPPER: "a".repeat(32),
  TOTP_ENC_KEY: "b".repeat(32),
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
    expect(() => loadEnv({ ...base, SESSION_PEPPER: "court" })).toThrow(/SESSION_PEPPER/);
  });

  it("refuse une URL de base manquante", () => {
    expect(() => loadEnv({ ...base, DATABASE_URL: undefined })).toThrow(/DATABASE_URL/);
  });

  it.each(["SESSION_PEPPER", "TOTP_ENC_KEY"])(
    "refuse un secret de dev en production (%s)",
    (key) => {
      expect(() =>
        loadEnv({ ...base, NODE_ENV: "production", [key]: "dev_only_".padEnd(40, "x") }),
      ).toThrow(key);
    },
  );

  it("exige https pour les liens envoyés en production", () => {
    const production = { ...base, NODE_ENV: "production" };
    expect(() => loadEnv(production)).toThrow(/PUBLIC_WEB_URL/);
    expect(loadEnv({ ...production, PUBLIC_WEB_URL: "https://cali.test" }).NODE_ENV).toBe(
      "production",
    );
  });

  it("laisse la documentation au réglage par défaut, sauf choix explicite", () => {
    expect(loadEnv(base).API_DOCS_ENABLED).toBeUndefined();
    expect(loadEnv({ ...base, API_DOCS_ENABLED: "false" }).API_DOCS_ENABLED).toBe(false);
    expect(() => loadEnv({ ...base, API_DOCS_ENABLED: "peut-être" })).toThrow(/API_DOCS_ENABLED/);
  });
});
