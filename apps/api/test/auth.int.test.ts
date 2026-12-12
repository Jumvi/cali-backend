import type { INestApplication } from "@nestjs/common";
import { createPrismaClient } from "@cali/db";
import { Redis } from "ioredis";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestApp, sentCodes } from "./app.js";

let app: INestApplication;
let phoneCounter = 0;
const newPhone = () =>
  `+24389${String(Date.now()).slice(-5)}${String(++phoneCounter).padStart(2, "0")}`;
const http = () => request(app.getHttpServer() as Parameters<typeof request>[0]);

async function login(phone: string) {
  await http().post("/api/v1/auth/otp/request").send({ phone }).expect(204);
  const res = await http()
    .post("/api/v1/auth/otp/verify")
    .send({ phone, code: sentCodes.get(phone) })
    .expect(200);
  const cookie = [res.headers["set-cookie"]].flat().find((c) => String(c).startsWith("cali_rt="));
  return {
    accessToken: res.body.accessToken as string,
    cookie: String(cookie).split(";")[0] ?? "",
  };
}

beforeAll(async () => {
  app = await createTestApp();
});

beforeEach(async () => {
  // Compteurs de limitation remis à zéro entre les tests.
  const redis = new Redis(process.env.REDIS_URL ?? "");
  const keys = await redis.keys("rl:*");
  if (keys.length) await redis.del(...keys);
  await redis.quit();
});

afterAll(async () => {
  await app.close();
});

describe("auth OTP (intégration)", () => {
  it("connecte un nouvel étudiant et expose /me", async () => {
    const phone = newPhone();
    const { accessToken, cookie } = await login(phone);
    expect(cookie).toMatch(/^cali_rt=/);

    const me = await http()
      .get("/api/v1/me")
      .set("Authorization", `Bearer ${accessToken}`)
      .expect(200);
    expect(me.body.phone).toBe(phone);
    expect(me.body.roles).toEqual([{ role: "STUDENT", campusId: null }]);
  });

  it("pose un cookie de refresh httpOnly, SameSite=Strict, limité à /api/v1/auth", async () => {
    const phone = newPhone();
    await http().post("/api/v1/auth/otp/request").send({ phone }).expect(204);
    const res = await http()
      .post("/api/v1/auth/otp/verify")
      .send({ phone, code: sentCodes.get(phone) });
    const cookie = String([res.headers["set-cookie"]].flat()[0]);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);
    expect(cookie).toMatch(/Path=\/api\/v1\/auth/);
  });

  it("refuse un mauvais code puis un code déjà utilisé", async () => {
    const phone = newPhone();
    await http().post("/api/v1/auth/otp/request").send({ phone }).expect(204);
    const bad = await http()
      .post("/api/v1/auth/otp/verify")
      .send({ phone, code: "000000" === sentCodes.get(phone) ? "111111" : "000000" });
    expect(bad.status).toBe(401);
    expect(bad.body.code).toBe("OTP_INVALID");

    await http()
      .post("/api/v1/auth/otp/verify")
      .send({ phone, code: sentCodes.get(phone) })
      .expect(200);
    const reused = await http()
      .post("/api/v1/auth/otp/verify")
      .send({ phone, code: sentCodes.get(phone) });
    expect(reused.body.code).toBe("OTP_EXPIRED");
  });

  it("invalide le code après 5 essais", async () => {
    const phone = newPhone();
    await http().post("/api/v1/auth/otp/request").send({ phone }).expect(204);
    const wrong = sentCodes.get(phone) === "000000" ? "111111" : "000000";
    for (let i = 0; i < 4; i++) {
      expect(
        (await http().post("/api/v1/auth/otp/verify").send({ phone, code: wrong })).body.code,
      ).toBe("OTP_INVALID");
    }
    expect(
      (await http().post("/api/v1/auth/otp/verify").send({ phone, code: wrong })).body.code,
    ).toBe("OTP_EXPIRED");
    expect(
      (
        await http()
          .post("/api/v1/auth/otp/verify")
          .send({ phone, code: sentCodes.get(phone) })
      ).body.code,
    ).toBe("OTP_EXPIRED");
  });

  it("limite les demandes de code (1 par minute et par numéro)", async () => {
    const phone = newPhone();
    await http().post("/api/v1/auth/otp/request").send({ phone }).expect(204);
    const res = await http().post("/api/v1/auth/otp/request").send({ phone });
    expect(res.status).toBe(429);
    expect(res.body.code).toBe("RATE_LIMITED");
    expect(res.body.retryAfter).toBeGreaterThan(0);
  });

  it("fait tourner le refresh token et détecte sa réutilisation (vol)", async () => {
    const { cookie: first } = await login(newPhone());

    const rotated = await http().post("/api/v1/auth/refresh").set("Cookie", first).expect(200);
    expect(rotated.body.accessToken).toEqual(expect.any(String));
    const second = String([rotated.headers["set-cookie"]].flat()[0]).split(";")[0] ?? "";
    expect(second).not.toBe(first);

    const reuse = await http().post("/api/v1/auth/refresh").set("Cookie", first);
    expect(reuse.status).toBe(401);
    expect(reuse.body.code).toBe("REFRESH_INVALID");
    // Toute la famille est révoquée : le jeton légitime ne marche plus non plus.
    await http().post("/api/v1/auth/refresh").set("Cookie", second).expect(401);
  });

  it("déconnecte et révoque le refresh token", async () => {
    const { cookie } = await login(newPhone());
    await http().post("/api/v1/auth/logout").set("Cookie", cookie).expect(204);
    await http().post("/api/v1/auth/refresh").set("Cookie", cookie).expect(401);
  });
});

describe("gardes (intégration)", () => {
  it("exige un jeton sur toute route non publique", async () => {
    const res = await http().get("/api/v1/me").expect(401);
    expect(res.headers["content-type"]).toMatch(/application\/problem\+json/);
    await http().get("/api/v1/me").set("Authorization", "Bearer faux.jeton.jwt").expect(401);
  });

  it("applique la matrice §9 : un étudiant ne lit pas le journal d'audit", async () => {
    const { accessToken } = await login(newPhone());
    const res = await http()
      .get("/api/v1/staff/audit")
      .set("Authorization", `Bearer ${accessToken}`);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("FORBIDDEN");
  });

  it("valide les entrées (objet strict)", async () => {
    const res = await http()
      .post("/api/v1/auth/otp/request")
      .send({ phone: "+243812345678", role: "ADMIN" });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("VALIDATION_FAILED");
  });

  it("expose la santé sans authentification", async () => {
    await http().get("/api/v1/health").expect(200, { status: "up", database: "up", redis: "up" });
  });
});

describe("comptes particuliers (intégration)", () => {
  const prisma = createPrismaClient(process.env.TEST_DATABASE_URL ?? "");
  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function verify(phone: string) {
    await http().post("/api/v1/auth/otp/request").send({ phone }).expect(204);
    return http()
      .post("/api/v1/auth/otp/verify")
      .send({ phone, code: sentCodes.get(phone) });
  }

  it("refuse la connexion OTP au personnel (mot de passe + TOTP obligatoires)", async () => {
    const phone = newPhone();
    await prisma.user.create({ data: { phone, roles: { create: { role: "FINANCE" } } } });
    const res = await verify(phone);
    expect(res.status).toBe(403);
    expect(res.headers["set-cookie"]).toBeUndefined();
  });

  it("refuse un compte désactivé", async () => {
    const phone = newPhone();
    await prisma.user.create({
      data: { phone, status: "SUSPENDED", roles: { create: { role: "STUDENT" } } },
    });
    expect((await verify(phone)).status).toBe(403);
  });

  it("coupe l'accès dès qu'un compte est suspendu (rôles relus à chaque requête)", async () => {
    const phone = newPhone();
    const { accessToken } = await login(phone);
    await prisma.user.update({ where: { phone }, data: { status: "SUSPENDED" } });
    await http().get("/api/v1/me").set("Authorization", `Bearer ${accessToken}`).expect(401);
  });

  it("autorise la direction à lire le journal d'audit", async () => {
    const phone = newPhone();
    const { accessToken } = await login(phone);
    const user = await prisma.user.findUniqueOrThrow({ where: { phone } });
    await prisma.roleAssignment.create({ data: { userId: user.id, role: "MANAGEMENT" } });
    const res = await http()
      .get("/api/v1/staff/audit")
      .set("Authorization", `Bearer ${accessToken}`)
      .expect(200);
    expect(res.body).toEqual(
      expect.arrayContaining([expect.objectContaining({ action: "auth.signup" })]),
    );
  });
});
