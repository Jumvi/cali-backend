import { describe, expect, it, vi } from "vitest";
import { SessionService } from "./session.service.js";

const DAY = 24 * 3600 * 1000;

function setup(row: Record<string, unknown> = {}) {
  const down = () => Promise.reject(new Error("Valkey indisponible"));
  const redis = { get: vi.fn(down), set: vi.fn(down), multi: () => ({ set: vi.fn(), exec: down }) };
  const authSession = {
    findUnique: vi.fn().mockResolvedValue({
      id: "s1",
      userId: "u1",
      kind: "STUDENT",
      lastSeenAt: new Date(),
      expiresAt: new Date(Date.now() + DAY),
      revokedAt: null,
      user: { status: "ACTIVE", deletedAt: null, roles: [{ role: "STUDENT", campusId: null }] },
      ...row,
    }),
    updateMany: vi.fn().mockResolvedValue({ count: 1 }),
  };
  const config = { SESSION_PEPPER: "p".repeat(32) };
  const service = new SessionService({ authSession } as never, redis as never, config as never);
  return { service, authSession };
}

describe("SessionService sans Valkey", () => {
  it("lit la session en base", async () => {
    await expect(setup().service.resolve("jeton")).resolves.toMatchObject({ userId: "u1" });
  });
  it("refuse une session révoquée ou expirée", async () => {
    await expect(setup({ revokedAt: new Date() }).service.resolve("jeton")).resolves.toBeNull();
    await expect(setup({ expiresAt: new Date(0) }).service.resolve("jeton")).resolves.toBeNull();
  });
  it("révoque en base même si le cache ne répond pas", async () => {
    const { service, authSession } = setup();
    await expect(service.revoke("jeton")).resolves.toEqual({ userId: "u1" });
    expect(authSession.updateMany).toHaveBeenCalledOnce();
  });
});

describe("prolongation", () => {
  it("prolonge de 30 jours une session étudiante vue il y a plus d'un jour", async () => {
    const session = await setup({ lastSeenAt: new Date(Date.now() - 2 * DAY) }).service.resolve(
      "j",
    );
    expect(session?.renewedUntil?.getTime()).toBeGreaterThan(Date.now() + 29 * DAY);
  });
  it("ne prolonge ni une session récente, ni celle du personnel", async () => {
    expect((await setup().service.resolve("j"))?.renewedUntil).toBeUndefined();
    const staff = setup({ kind: "STAFF", lastSeenAt: new Date(Date.now() - 2 * DAY) });
    expect((await staff.service.resolve("j"))?.renewedUntil).toBeUndefined();
  });
});
