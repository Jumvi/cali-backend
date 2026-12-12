import { type ChildProcess, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import type { INestApplication } from "@nestjs/common";
import { createPrismaClient, type PrismaClient } from "@cali/db";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createTestApp } from "./app.js";

/**
 * Chaîne RÉELLE, sans rien simuler : API → file BullMQ → worker (processus séparé) →
 * SMTP → Mailpit, où l'on lit le code comme le ferait l'étudiant.
 */
const MAILPIT = process.env.MAILPIT_URL ?? "http://localhost:8025";
let app: INestApplication;
let prisma: PrismaClient;
let worker: ChildProcess;

const post = (path: string, body: object) =>
  request(app.getHttpServer() as Parameters<typeof request>[0])
    .post(`/api/v1/${path}`)
    .send(body);

/** Attend le message dans Mailpit et renvoie la partie recherchée. */
function received(query: string, pattern: RegExp): Promise<string> {
  return vi.waitFor(
    async () => {
      const url = `${MAILPIT}/api/v1/search?query=${encodeURIComponent(query)}`;
      const { messages } = (await (await fetch(url)).json()) as { messages: { ID: string }[] };
      for (const { ID } of messages) {
        const res = await fetch(`${MAILPIT}/api/v1/message/${ID}`);
        const match = pattern.exec(((await res.json()) as { Text: string }).Text);
        if (match?.[1]) return match[1];
      }
      throw new Error(`message introuvable : ${query}`);
    },
    { timeout: 15_000, interval: 250 },
  );
}

beforeAll(async () => {
  app = await createTestApp({ realNotifications: true });
  prisma = createPrismaClient(process.env.TEST_DATABASE_URL ?? "");
  worker = spawn("node", [resolve(import.meta.dirname, "../../worker/dist/main.js")], {
    env: { ...process.env, NODE_ENV: "test", LOG_LEVEL: "error" },
    stdio: ["ignore", "ignore", "inherit"],
  });
});
afterAll(async () => {
  worker.kill();
  await prisma.$disconnect();
  await app.close();
});

describe("parcours complet avec de vrais messages", () => {
  it("par e-mail : inscription, connexion par code, mot de passe oublié", async () => {
    const email = `${randomUUID().slice(0, 8)}@example.test`;
    await post("auth/signup/code", { email }).expect(204);
    const code = await received(`to:${email}`, /code est (\d{6})/);
    const verified = await post("auth/signup/verify", { email, code }).expect(200);
    const signupToken = verified.body.signupToken as string;
    const names = { firstName: "Grâce", lastName: "Mbala" };
    const account = await post("auth/signup/complete", { signupToken, ...names }).expect(201);
    const identifier = await received(`to:${email}`, /identifiant est (CE\d{2}-\d{5})/);
    expect(identifier).toBe(account.body.identifier);

    await post("auth/password/forgot", { identifier }).expect(204);
    const token = await received(`to:${email}`, /mot-de-passe#token=(\S+)/);
    const password = "soleil-fleuve-mangue";
    await post("auth/password/reset", { token, newPassword: password }).expect(204);
    await post("auth/login/password", { identifier, password }).expect(200);

    const rows = await prisma.notification.findMany({ where: { recipient: email } });
    expect(rows.map((n) => n.template).sort()).toEqual([
      "account_created",
      "otp",
      "password_reset",
    ]);
    expect(rows.every((n) => n.status === "SENT" && n.sentAt !== null)).toBe(true);
    // Ni code ni lien en base.
    expect(JSON.stringify(rows)).not.toContain(code);
    expect(JSON.stringify(rows)).not.toContain(token);
  });

  it("par SMS : le code arrive au fournisseur", async () => {
    const phone = `+24381${String(Date.now()).slice(-7)}`;
    await post("auth/signup/code", { phone }).expect(204);
    const code = await received(`subject:"${phone}"`, /code est (\d{6})/);
    await post("auth/signup/verify", { phone, code }).expect(200);
  });
});
