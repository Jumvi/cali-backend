import { randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import type { Role } from "@cali/contracts";
import { createPrismaClient, type PrismaClient } from "@cali/db";
import { Redis } from "ioredis";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SessionService } from "../src/auth/session.service.js";
import { TOTP_STEP_SEC, totpAt } from "../src/auth/totp.js";
import { createStaffAccount } from "../src/cli/staff-account.js";
import { REDIS } from "../src/redis/redis.module.js";
import { createTestApp, lastMessage, sent } from "./app.js";

const PASSWORD = "mot-de-passe-solide";
const CALI_ID = /^CE\d{2}-\d{5}$/;

let app: INestApplication;
let prisma: PrismaClient;
let redis: Redis;
let phoneCounter = 0;

const newPhone = () =>
  `+24389${String(Date.now()).slice(-5)}${String(++phoneCounter).padStart(2, "0")}`;
const newEmail = () => `${randomUUID().slice(0, 8)}@example.test`;
const http = () => request(app.getHttpServer() as Parameters<typeof request>[0]);
const post = (path: string, body: object = {}, cookie = "") =>
  http().post(`/api/v1/${path}`).set("Cookie", cookie).send(body);
const get = (path: string, cookie = "") => http().get(`/api/v1/${path}`).set("Cookie", cookie);

function cookieOf(res: { headers: Record<string, string | string[] | undefined> }): string {
  const raw = [res.headers["set-cookie"]].flat().find((c) => c?.startsWith("cali_session="));
  return raw?.split(";")[0] ?? "";
}

const otpFor = (to: string) => lastMessage(to, "otp")?.data.code ?? "";
const wrongCode = (code: string) => (code === "000000" ? "111111" : "000000");
const tokenIn = (url: string | undefined) => url?.split("#token=")[1] ?? "";

async function signupToken(contact: { phone: string } | { email: string }): Promise<string> {
  await post("auth/signup/code", contact).expect(204);
  const code = otpFor("phone" in contact ? contact.phone : contact.email);
  const res = await post("auth/signup/verify", { ...contact, code }).expect(200);
  expect(res.body.status).toBe("verified");
  return res.body.signupToken as string;
}

async function signup(
  options: { contact?: { phone: string } | { email: string }; extra?: object } = {},
) {
  const phone = newPhone();
  const token = await signupToken(options.contact ?? { phone });
  const res = await post("auth/signup/complete", {
    signupToken: token,
    firstName: "Grâce",
    lastName: "Mbala",
    ...options.extra,
  }).expect(201);
  const identifier = res.body.identifier as string;
  const user = await prisma.user.findUniqueOrThrow({ where: { loginId: identifier } });
  return { phone, identifier, cookie: cookieOf(res), userId: user.id, res };
}

async function createStaff(role: "ADMIN" | "FINANCE" | "MANAGEMENT" = "ADMIN") {
  const email = newEmail();
  const account = await createStaffAccount(prisma, process.env.TOTP_ENC_KEY ?? "", {
    email,
    firstName: "Paul",
    lastName: "Staff",
    role,
    password: PASSWORD,
  });
  const base32 = new URL(account.totpUri).searchParams.get("secret") ?? "";
  return { email, identifier: account.identifier, secret: decodeBase32(base32) };
}

function decodeBase32(text: string): Buffer {
  const bits = Array.from(text)
    .map((c) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0"))
    .join("");
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
}

const currentTotp = (secret: Buffer) =>
  totpAt(secret, Math.floor(Date.now() / 1000 / TOTP_STEP_SEC));

async function clearRateLimits() {
  const keys = await redis.keys("rl:*");
  if (keys.length) await redis.del(...keys);
}

beforeAll(async () => {
  app = await createTestApp();
  prisma = createPrismaClient(process.env.TEST_DATABASE_URL ?? "");
  redis = new Redis(process.env.REDIS_URL ?? "");
});
beforeEach(async () => {
  await clearRateLimits();
  sent.length = 0;
});
afterAll(async () => {
  await redis.quit();
  await prisma.$disconnect();
  await app.close();
});

describe("création de compte", () => {
  it("par téléphone : identifiant CALI, session et fiche étudiant", async () => {
    const { phone, identifier, cookie } = await signup();
    expect(identifier).toMatch(CALI_ID);
    expect(lastMessage(phone)).toMatchObject({ template: "account_created", data: { identifier } });

    const me = await get("me", cookie).expect(200);
    expect(me.body).toMatchObject({
      identifier,
      phone,
      hasPassword: false,
      firstName: "Grâce",
      roles: [{ role: "STUDENT", campusId: null }],
      student: { studentNo: identifier },
    });
    expect(me.body).not.toHaveProperty("passwordHash");
  });

  it("par e-mail : le code puis l'identifiant partent par e-mail", async () => {
    const email = newEmail();
    const { identifier } = await signup({ contact: { email } });
    expect(lastMessage(email, "account_created")?.data.identifier).toBe(identifier);
    await post("auth/login/code", { identifier }).expect(204);
    await post("auth/login/code/verify", { identifier, code: otpFor(email) }).expect(200);
  });

  it("pose un cookie httpOnly, SameSite=Lax, valable 30 jours", async () => {
    const { res } = await signup();
    const raw = String([res.headers["set-cookie"]].flat()[0]);
    expect(raw).toMatch(/HttpOnly/);
    expect(raw).toMatch(/SameSite=Lax/);
    const days = (Date.parse(res.body.expiresAt as string) - Date.now()) / 86_400_000;
    expect(Math.round(days)).toBe(30);
  });

  it("contact déjà connu : même réponse à la demande, identifiant rendu après le code", async () => {
    const { phone, identifier } = await signup();
    await clearRateLimits();
    await post("auth/signup/code", { phone }).expect(204);
    const res = await post("auth/signup/verify", { phone, code: otpFor(phone) }).expect(200);
    expect(res.body).toEqual({ status: "existing", identifier });
  });

  it("n'accepte un jeton d'inscription qu'une fois", async () => {
    const token = await signupToken({ phone: newPhone() });
    const body = { signupToken: token, firstName: "A", lastName: "B" };
    await post("auth/signup/complete", body).expect(201);
    expect((await post("auth/signup/complete", body).expect(401)).body.code).toBe("TOKEN_INVALID");
  });

  it("refuse deux inscriptions menées en parallèle avec le même contact", async () => {
    const phone = newPhone();
    const first = await signupToken({ phone });
    await clearRateLimits();
    const second = await signupToken({ phone });
    const names = { firstName: "A", lastName: "B" };
    await post("auth/signup/complete", { signupToken: first, ...names }).expect(201);
    const res = await post("auth/signup/complete", { signupToken: second, ...names }).expect(409);
    expect(res.body.code).toBe("CONTACT_TAKEN");
  });

  it("attribue 20 identifiants différents à 20 inscriptions simultanées", async () => {
    const tokens: string[] = [];
    for (let i = 0; i < 20; i++) {
      await clearRateLimits();
      tokens.push(await signupToken({ phone: newPhone() }));
    }
    const results = await Promise.all(
      tokens.map((t) =>
        post("auth/signup/complete", { signupToken: t, firstName: "A", lastName: "B" }),
      ),
    );
    expect(results.map((r) => r.status)).toEqual(Array(20).fill(201));
    expect(new Set(results.map((r) => r.body.identifier as string)).size).toBe(20);
  });
});

describe("codes à usage unique", () => {
  it("refuse un mauvais code, puis un code déjà utilisé", async () => {
    const { phone, identifier } = await signup();
    await post("auth/login/code", { identifier }).expect(204);
    const code = otpFor(phone);
    const bad = await post("auth/login/code/verify", { identifier, code: wrongCode(code) });
    expect(bad.body.code).toBe("OTP_INVALID");
    await post("auth/login/code/verify", { identifier, code }).expect(200);
    const reused = await post("auth/login/code/verify", { identifier, code });
    expect(reused.body.code).toBe("OTP_EXPIRED");
  });

  it("invalide le code après 5 essais", async () => {
    const { phone, identifier } = await signup();
    await post("auth/login/code", { identifier }).expect(204);
    const code = otpFor(phone);
    const attempt = async (value: string) =>
      (await post("auth/login/code/verify", { identifier, code: value })).body.code as string;
    for (let i = 0; i < 4; i++) expect(await attempt(wrongCode(code))).toBe("OTP_INVALID");
    expect(await attempt(wrongCode(code))).toBe("OTP_EXPIRED");
    expect(await attempt(code)).toBe("OTP_EXPIRED");
  });

  it("un code d'un usage ne sert pas à un autre", async () => {
    const { phone, identifier } = await signup();
    await post("auth/password/forgot", { identifier }).expect(204);
    const res = await post("auth/login/code/verify", { identifier, code: otpFor(phone) });
    expect(res.status).toBe(401);
  });

  it("refuse un mauvais code d'inscription", async () => {
    const phone = newPhone();
    await post("auth/signup/code", { phone }).expect(204);
    const code = otpFor(phone);
    const bad = await post("auth/signup/verify", { phone, code: wrongCode(code) }).expect(401);
    expect(bad.body.code).toBe("OTP_INVALID");
    await post("auth/signup/verify", { phone, code }).expect(200);
    const reused = await post("auth/signup/verify", { phone, code }).expect(401);
    expect(reused.body.code).toBe("OTP_EXPIRED");
  });

  it("refuse un code expiré", async () => {
    const { phone, identifier } = await signup();
    await post("auth/login/code", { identifier }).expect(204);
    await prisma.otpCode.updateMany({
      where: { subject: identifier },
      data: { expiresAt: new Date(0) },
    });
    const res = await post("auth/login/code/verify", { identifier, code: otpFor(phone) });
    expect(res.body.code).toBe("OTP_EXPIRED");
  });

  it("limite les demandes à 1 par minute", async () => {
    const phone = newPhone();
    await post("auth/signup/code", { phone }).expect(204);
    const res = await post("auth/signup/code", { phone }).expect(429);
    expect(res.body).toMatchObject({ code: "RATE_LIMITED" });
    expect(res.body.retryAfter).toBeGreaterThan(0);
  });
});

describe("connexion", () => {
  it("par mot de passe, en tolérant la saisie de l'identifiant", async () => {
    const { identifier } = await signup({ extra: { password: PASSWORD } });
    const typed = identifier.toLowerCase().replace("-", "");
    const res = await post("auth/login/password", { identifier: typed, password: PASSWORD });
    expect(res.status).toBe(200);
    await get("me", cookieOf(res)).expect(200);
  });

  it("répond pareil pour un identifiant inconnu, un mauvais mot de passe ou aucun", async () => {
    const withPassword = await signup({ extra: { password: PASSWORD } });
    const without = await signup();
    const bodies = [];
    for (const identifier of ["CE27-99999", withPassword.identifier, without.identifier]) {
      const res = await post("auth/login/password", { identifier, password: "faux-mot-de-passe" });
      expect(res.status).toBe(401);
      bodies.push(res.body);
    }
    expect(bodies[0].code).toBe("CREDENTIALS_INVALID");
    expect(bodies[1]).toEqual(bodies[0]);
    expect(bodies[2]).toEqual(bodies[0]);
  });

  it("par code : un identifiant inconnu se comporte comme un compte existant", async () => {
    const identifier = "CE27-99998";
    await post("auth/login/code", { identifier }).expect(204);
    expect(sent).toHaveLength(0);
    const res = await post("auth/login/code/verify", { identifier, code: "123456" });
    expect(res.body.code).toBe("OTP_INVALID");
  });

  it("bloque un identifiant après 10 essais en 10 minutes", async () => {
    const { identifier } = await signup({ extra: { password: PASSWORD } });
    for (let i = 0; i < 10; i++) {
      await post("auth/login/password", { identifier, password: "faux" }).expect(401);
    }
    await post("auth/login/password", { identifier, password: PASSWORD }).expect(429);
  });

  it("limite les connexions par minute et par IP, tous identifiants confondus", async () => {
    const max = Number(process.env.LOGIN_MAX_PER_MIN_IP);
    const { identifier } = await signup({ extra: { password: PASSWORD } });
    await post("auth/login/password", { identifier, password: PASSWORD }).expect(200);
    const [key = ""] = await redis.keys("rl:login-ip:*");
    await redis.set(key, max, "EX", 60);
    const blocked = await post("auth/login/password", { identifier, password: PASSWORD });
    expect(blocked.status).toBe(429);
    const other = { identifier: "CE27-99997", code: "123456" };
    await post("auth/login/code/verify", other).expect(429);
  });

  it("n'envoie pas de code à un compte suspendu, et refuse un code déjà reçu", async () => {
    const { phone, userId, identifier } = await signup();
    await post("auth/login/code", { identifier }).expect(204);
    const code = otpFor(phone);
    await prisma.user.update({ where: { id: userId }, data: { status: "SUSPENDED" } });
    await post("auth/login/code/verify", { identifier, code }).expect(403);
    await clearRateLimits();
    sent.length = 0;
    await post("auth/login/code", { identifier }).expect(204);
    await post("auth/password/forgot", { identifier }).expect(204);
    await post("auth/identifier/recover", { phone }).expect(204);
    expect(sent).toHaveLength(0);
  });

  it("refuse un compte suspendu", async () => {
    const { userId, identifier } = await signup({ extra: { password: PASSWORD } });
    await prisma.user.update({ where: { id: userId }, data: { status: "SUSPENDED" } });
    await post("auth/login/password", { identifier, password: PASSWORD }).expect(403);
  });
});

describe("personnel", () => {
  it("exige mot de passe ET code TOTP, pour une session de 12 h", async () => {
    const { identifier, secret } = await createStaff();
    const missing = await post("auth/login/password", { identifier, password: PASSWORD });
    expect(missing.status).toBe(401);
    expect(missing.body.code).toBe("TOTP_REQUIRED");

    const totp = currentTotp(secret);
    const res = await post("auth/login/password", { identifier, password: PASSWORD, totp });
    expect(res.status).toBe(200);
    const hours = (Date.parse(res.body.expiresAt as string) - Date.now()) / 3_600_000;
    expect(Math.round(hours)).toBe(12);
    await get("staff/audit", cookieOf(res)).expect(200);

    // Le même code ne peut pas être rejoué.
    const replay = await post("auth/login/password", { identifier, password: PASSWORD, totp });
    expect(replay.body.code).toBe("CREDENTIALS_INVALID");
  });

  it("refuse un mauvais code TOTP et le note dans le journal d'audit", async () => {
    const { identifier, secret } = await createStaff();
    const totp = wrongCode(currentTotp(secret));
    const res = await post("auth/login/password", { identifier, password: PASSWORD, totp });
    expect(res.body.code).toBe("CREDENTIALS_INVALID");
    const user = await prisma.user.findUniqueOrThrow({ where: { loginId: identifier } });
    const log = await prisma.auditLog.findFirst({
      where: { actorId: user.id, action: "auth.totp_failed" },
    });
    expect(log).toMatchObject({ actorType: "STAFF" });
  });

  it("refuse un compte du personnel sans TOTP configuré", async () => {
    const { identifier } = await createStaff();
    await prisma.user.update({ where: { loginId: identifier }, data: { totpSecretEnc: null } });
    await post("auth/login/password", { identifier, password: PASSWORD }).expect(403);
  });

  it("ne reçoit jamais de code par SMS ou e-mail", async () => {
    const { identifier } = await createStaff();
    await post("auth/login/code", { identifier }).expect(204);
    expect(sent).toHaveLength(0);
  });

  it("perd sa session étudiante (sans TOTP) en devenant membre du personnel", async () => {
    const { cookie, userId } = await signup();
    await get("me", cookie).expect(200);
    await grant(userId, "FINANCE");
    await get("me", cookie).expect(401);
  });
});

async function grant(userId: string, role: Role) {
  await prisma.roleAssignment.create({ data: { userId, role } });
  await app.get(SessionService).refreshRoles(userId);
}

describe("sessions", () => {
  it("expire, et se prolonge de 30 jours quand elle sert", async () => {
    const { cookie, userId } = await signup();
    const set = (data: object) => prisma.authSession.updateMany({ where: { userId }, data });
    const soon = new Date(Date.now() + 3_600_000);
    await set({ lastSeenAt: new Date(Date.now() - 2 * 86_400_000), expiresAt: soon });
    const res = await get("me", cookie).expect(200);
    expect(cookieOf(res)).toBe(cookie); // même jeton, cookie prolongé
    const row = await prisma.authSession.findFirstOrThrow({ where: { userId } });
    expect(row.expiresAt.getTime()).toBeGreaterThan(Date.now() + 29 * 86_400_000);

    await app.get(SessionService).refreshRoles(userId); // vide le cache
    await set({ expiresAt: new Date(0) });
    await get("me", cookie).expect(401);
  });

  it("la déconnexion vaut dès la requête suivante, cache rempli", async () => {
    const { cookie } = await signup();
    await get("me", cookie).expect(200);
    await get("me", cookie).expect(200); // servi par le cache
    await post("auth/logout", {}, cookie).expect(204);
    await get("me", cookie).expect(401);
    await post("auth/logout", {}, cookie).expect(204); // idempotent
  });

  it("« déconnecter partout » ferme tous les appareils", async () => {
    const { cookie, identifier } = await signup({ extra: { password: PASSWORD } });
    const other = cookieOf(await post("auth/login/password", { identifier, password: PASSWORD }));
    await get("me", other).expect(200);
    await post("auth/logout-all", {}, cookie).expect(204);
    await get("me", other).expect(401);
    await get("me", cookie).expect(401);
  });

  it("une suspension coupe l'accès immédiatement", async () => {
    const { cookie, userId } = await signup();
    await get("me", cookie).expect(200);
    await prisma.user.update({ where: { id: userId }, data: { status: "SUSPENDED" } });
    await app.get(SessionService).revokeAll(userId);
    await get("me", cookie).expect(401);
  });

  it("un nouveau rôle est pris en compte immédiatement", async () => {
    const { cookie, userId } = await signup();
    await get("me", cookie).expect(200);
    await grant(userId, "TEACHER");
    const me = await get("me", cookie).expect(200);
    expect(me.body.roles).toHaveLength(2);
  });

  it("ne stocke jamais le jeton en clair", async () => {
    const { cookie, userId } = await signup();
    const row = await prisma.authSession.findFirstOrThrow({ where: { userId } });
    expect(cookie).not.toContain(row.tokenHash);
    expect(row.tokenHash).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("oublis", () => {
  it("renvoie l'identifiant au contact, sans révéler les inconnus", async () => {
    const { phone, identifier } = await signup();
    await post("auth/identifier/recover", { phone }).expect(204);
    expect(lastMessage(phone, "identifier_reminder")?.data.identifier).toBe(identifier);
    const unknown = newPhone();
    await post("auth/identifier/recover", { phone: unknown }).expect(204);
    expect(lastMessage(unknown)).toBeUndefined();
  });

  it("réinitialise par code SMS et ferme toutes les sessions", async () => {
    const { phone, identifier, cookie } = await signup();
    await post("auth/password/forgot", { identifier }).expect(204);
    const body = { identifier, code: otpFor(phone), newPassword: PASSWORD };
    await post("auth/password/reset", body).expect(204);
    await get("me", cookie).expect(401);
    await post("auth/login/password", { identifier, password: PASSWORD }).expect(200);
  });

  it("refuse un mauvais code de réinitialisation et un compte inconnu", async () => {
    const { phone, identifier } = await signup();
    await post("auth/password/forgot", { identifier }).expect(204);
    const reset = (code: string) =>
      post("auth/password/reset", { identifier, code, newPassword: PASSWORD });
    expect((await reset(wrongCode(otpFor(phone)))).body.code).toBe("OTP_INVALID");
    await reset(otpFor(phone)).expect(204);
    expect((await reset(otpFor(phone))).body.code).toBe("OTP_EXPIRED");
    sent.length = 0;
    await post("auth/password/forgot", { identifier: "CE27-99996" }).expect(204);
    expect(sent).toHaveLength(0);
  });

  it("envoie un lien à l'étudiant inscrit par e-mail", async () => {
    const email = newEmail();
    const { identifier } = await signup({ contact: { email } });
    const token = await forgot(email, identifier);
    await post("auth/password/reset", { token, newPassword: PASSWORD }).expect(204);
    await post("auth/login/password", { identifier, password: PASSWORD }).expect(200);
  });

  it("réinitialise le personnel par lien e-mail, valable une fois", async () => {
    const { email, identifier } = await createStaff();
    const first = await forgot(email, identifier);
    const second = await forgot(email, identifier);
    const reset = (token: string) =>
      post("auth/password/reset", { token, newPassword: "un-autre-mot-de-passe" });
    await reset(first).expect(204);
    await reset(first).expect(401);
    // Un lien demandé avant le changement est périmé lui aussi.
    await reset(second).expect(401);
  });

  async function forgot(email: string, identifier: string) {
    await clearRateLimits();
    await post("auth/password/forgot", { identifier, channel: "sms" }).expect(204);
    const url = lastMessage(email, "password_reset")?.data.url;
    expect(url).toMatch(/^http:\/\/localhost:3000\/connexion\/mot-de-passe#token=/);
    return tokenIn(url);
  }
});

describe("mon compte", () => {
  const put = (path: string, body: object, cookie: string) =>
    http().put(`/api/v1/${path}`).set("Cookie", cookie).send(body);

  it("définit puis change le mot de passe, et ferme les autres sessions", async () => {
    const { cookie, identifier } = await signup();
    await put("me/password", { newPassword: PASSWORD }, cookie).expect(204);
    const other = cookieOf(await post("auth/login/password", { identifier, password: PASSWORD }));
    const next = "encore-un-mot-de-passe";
    const refused = await put("me/password", { newPassword: next }, cookie).expect(403);
    expect(refused.body.code).toBe("CREDENTIALS_INVALID");
    const body = { currentPassword: PASSWORD, newPassword: next };
    await put("me/password", body, cookie).expect(204);
    await get("me", cookie).expect(200);
    await get("me", other).expect(401);
  });

  it("n'enregistre l'e-mail qu'après le clic, et refuse celui d'un autre", async () => {
    const { cookie } = await signup();
    const email = newEmail();
    await post("me/email", { email }, cookie).expect(204);
    expect((await get("me", cookie)).body.email).toBeNull();
    const token = tokenIn(lastMessage(email, "email_verify")?.data.url);
    await post("auth/email/verify", { token }).expect(204);
    expect((await get("me", cookie)).body.email).toBe(email);

    // Le lien ne sert qu'une fois.
    const reused = await post("auth/email/verify", { token }).expect(401);
    expect(reused.body.code).toBe("TOKEN_INVALID");

    const thief = await signup();
    await post("me/email", { email }, thief.cookie).expect(204);
    const stolen = tokenIn(lastMessage(email, "email_verify")?.data.url);
    const res = await post("auth/email/verify", { token: stolen }).expect(409);
    expect(res.body.code).toBe("CONTACT_TAKEN");
  });
});

describe("limites de débit", () => {
  /** Répète l'appel jusqu'au refus ; échoue si aucune limite n'est atteinte. */
  async function untilLimited(call: () => request.Test, max = 12) {
    for (let i = 0; i < max; i++) {
      const res = await call();
      if (res.status === 429) {
        expect(res.body.code).toBe("RATE_LIMITED");
        return;
      }
    }
    expect.unreachable(`aucune limite après ${String(max)} appels`);
  }
  const identifier = "CE27-99995";
  const code = "123456";

  it("sur chaque envoi de message", async () => {
    const phone = newPhone();
    const { cookie } = await signup();
    await untilLimited(() => post("auth/login/code", { identifier }), 2);
    await untilLimited(() => post("auth/password/forgot", { identifier }), 2);
    await untilLimited(() => post("auth/identifier/recover", { phone }), 2);
    await untilLimited(() => post("me/email", { email: newEmail() }, cookie), 2);
  });

  it("sur chaque vérification", async () => {
    const { cookie } = await signup({ extra: { password: PASSWORD } });
    await untilLimited(() => post("auth/signup/verify", { phone: newPhone(), code }), 35);
    await clearRateLimits();
    await untilLimited(() => post("auth/login/code/verify", { identifier, code }));
    await untilLimited(() =>
      post("auth/password/reset", { identifier, code, newPassword: PASSWORD }),
    );
    const body = { currentPassword: "faux", newPassword: PASSWORD };
    await untilLimited(() => http().put("/api/v1/me/password").set("Cookie", cookie).send(body));
  });
});

describe("compte parent", () => {
  const child = { firstName: "Léa", lastName: "Mbala", relationship: "mother" };
  const patch = (id: string, body: object, cookie: string) =>
    http().patch(`/api/v1/me/students/${id}`).set("Cookie", cookie).send(body);

  it("inscrit un enfant sans compte propre et complète sa fiche", async () => {
    const { cookie, identifier } = await signup({ extra: { accountType: "parent" } });
    expect((await get("me", cookie)).body.student).toBeNull();
    const added = await post("me/children", { ...child, birthDate: "2017-05-03" }, cookie);
    expect(added.status).toBe(201);
    expect(added.body).toMatchObject({ birthDate: "2017-05-03", relationship: "mother" });
    expect(added.body.studentNo).toMatch(CALI_ID);
    expect(added.body.studentNo).not.toBe(identifier);

    const id = added.body.id as string;
    const updated = await patch(id, { commune: "Gombe" }, cookie).expect(200);
    expect(updated.body).toMatchObject({ commune: "Gombe", birthDate: "2017-05-03" });
    expect((await get("me/children", cookie)).body).toHaveLength(1);
  });

  it("complète sa propre fiche, champ par champ", async () => {
    const { cookie } = await signup();
    const { id } = (await get("me", cookie)).body.student as { id: string };
    await patch(id, { profession: "Infirmière", sex: "F" }, cookie).expect(200);
    const res = await patch(id, { city: "Kinshasa" }, cookie).expect(200);
    expect(res.body).toMatchObject({ profession: "Infirmière", sex: "F", city: "Kinshasa" });
  });

  it("limite à 15 enfants par compte", async () => {
    const { cookie } = await signup({ extra: { accountType: "parent" } });
    for (let i = 0; i < 15; i++) await post("me/children", child, cookie).expect(201);
    await post("me/children", child, cookie).expect(400);
  });

  it("ne donne accès ni à l'enfant d'un autre, ni à un étudiant inconnu", async () => {
    const owner = await signup();
    const added = await post("me/children", child, owner.cookie).expect(201);
    const stranger = await signup();
    await patch(added.body.id as string, { city: "X" }, stranger.cookie).expect(404);
    await patch(randomUUID(), { city: "X" }, stranger.cookie).expect(404);
    expect((await get("me/children", stranger.cookie)).body).toEqual([]);
  });
});

describe("gardes", () => {
  it("exige une session valide sur toute route non publique", async () => {
    const res = await get("me").expect(401);
    expect(res.headers["content-type"]).toMatch(/application\/problem\+json/);
    await get("me", "cali_session=faux").expect(401);
  });

  it("applique la matrice §9 : un étudiant ne lit pas le journal d'audit", async () => {
    const { cookie } = await signup();
    expect((await get("staff/audit", cookie).expect(403)).body.code).toBe("FORBIDDEN");
  });

  it("refuse une requête venant d'un autre site (CSRF)", async () => {
    const { cookie } = await signup();
    const from = (origin: string) => post("auth/logout-all", {}, cookie).set("Origin", origin);
    await from("https://pirate.test").expect(403);
    await from("null").expect(403);
    await get("me", cookie).expect(200);
    await from("http://localhost:3000").expect(204);
  });

  it("valide les entrées (objet strict)", async () => {
    const res = await post("auth/signup/code", { phone: "+243812345678", role: "ADMIN" });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("VALIDATION_FAILED");
  });

  it("expose la santé sans authentification, et répond 503 si Valkey est coupé", async () => {
    await get("health").expect(200, { status: "up", database: "up", redis: "up" });
    const ping = vi.spyOn(app.get<Redis>(REDIS), "ping").mockRejectedValue(new Error("coupé"));
    await get("health").expect(503);
    ping.mockRestore();
  });
});
