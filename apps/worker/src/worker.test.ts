import type { SmsJob } from "@cali/contracts";
import type { Job } from "bullmq";
import { describe, expect, it, vi } from "vitest";
import { loadEnv } from "./config/env.js";
import { MaintenanceProcessor } from "./maintenance/maintenance.processor.js";
import { renderSms, type SmsProvider } from "./sms/sms-provider.js";
import { SmsProcessor } from "./sms/sms.processor.js";

const base = {
  DATABASE_URL: "postgresql://u:p@localhost:5432/db",
  REDIS_URL: "redis://localhost:6379",
  SMTP_URL: "smtp://localhost:1025",
  MAIL_FROM: "CaliEnglish <no-reply@test>",
};

describe("configuration du worker", () => {
  it("accepte le fournisseur console en développement", () => {
    expect(loadEnv(base).SMS_PROVIDER).toBe("console");
  });
  it("refuse le fournisseur console en production (il affiche les codes)", () => {
    expect(() => loadEnv({ ...base, NODE_ENV: "production" })).toThrow(/interdit en production/);
  });
  it("refuse une configuration incomplète", () => {
    expect(() => loadEnv({ ...base, SMTP_URL: undefined })).toThrow(/SMTP_URL/);
  });
});

describe("SMS", () => {
  it("rend le SMS OTP en un seul message (≤ 160 caractères)", () => {
    const text = renderSms("otp", { code: "123456" });
    expect(text).toContain("123456");
    expect(text.length).toBeLessThanOrEqual(160);
  });

  const job = (attemptsMade = 0) =>
    ({
      data: {
        notificationId: "n1",
        to: "+243812345678",
        template: "otp",
        data: { code: "123456" },
      },
      attemptsMade,
      opts: { attempts: 3 },
    }) as unknown as Job<SmsJob>;

  function setup(send: SmsProvider["send"]) {
    const update = vi.fn().mockResolvedValue({});
    const processor = new SmsProcessor({ name: "test", send }, {
      notification: { update },
    } as never);
    return { processor, update };
  }

  it("envoie et marque la notification SENT", async () => {
    const send = vi.fn().mockResolvedValue(undefined);
    const { processor, update } = setup(send);
    await processor.process(job());
    expect(send).toHaveBeenCalledWith("+243812345678", expect.stringContaining("123456"));
    expect(update.mock.calls[0]?.[0]).toMatchObject({
      where: { id: "n1" },
      data: { status: "SENT" },
    });
  });

  it("laisse la tâche en file tant qu'il reste des essais, puis FAILED", async () => {
    const { processor, update } = setup(
      vi.fn().mockRejectedValue(new Error("opérateur indisponible")),
    );
    await expect(processor.process(job(0))).rejects.toThrow("opérateur indisponible");
    expect(update.mock.calls[0]?.[0].data.status).toBe("QUEUED");
    await expect(processor.process(job(2))).rejects.toThrow();
    expect(update.mock.calls[1]?.[0].data).toMatchObject({
      status: "FAILED",
      error: "opérateur indisponible",
    });
  });
});

describe("maintenance", () => {
  it("planifie la purge quotidienne et purge OTP et refresh expirés", async () => {
    const upsertJobScheduler = vi.fn().mockResolvedValue({});
    const prisma = {
      otpCode: { deleteMany: vi.fn().mockReturnValue("otp") },
      refreshToken: { deleteMany: vi.fn().mockReturnValue("rt") },
      $transaction: vi.fn().mockResolvedValue([{ count: 3 }, { count: 2 }]),
    };
    const processor = new MaintenanceProcessor(prisma as never, { upsertJobScheduler } as never);
    await processor.onApplicationBootstrap();
    expect(upsertJobScheduler).toHaveBeenCalledWith(
      "purge-auth-daily",
      expect.objectContaining({ pattern: "0 3 * * *" }),
      expect.anything(),
    );
    await expect(processor.process()).resolves.toEqual({ otp: 3, refresh: 2 });
  });
});
