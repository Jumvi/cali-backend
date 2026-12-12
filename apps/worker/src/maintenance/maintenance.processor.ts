import { InjectQueue, Processor, WorkerHost } from "@nestjs/bullmq";
import { Inject, Logger, type OnApplicationBootstrap } from "@nestjs/common";
import { MAINTENANCE_QUEUE } from "@cali/contracts";
import type { PrismaClient } from "@cali/db";
import type { Queue } from "bullmq";
import { PRISMA } from "../config/config.module.js";

const DAY_MS = 24 * 3600 * 1000;

/** Purge quotidienne (dossier §7.2) : codes OTP et sessions expirés. */
@Processor(MAINTENANCE_QUEUE)
export class MaintenanceProcessor extends WorkerHost implements OnApplicationBootstrap {
  private readonly logger = new Logger(MaintenanceProcessor.name);

  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @InjectQueue(MAINTENANCE_QUEUE) private readonly queue: Queue,
  ) {
    super();
  }

  async onApplicationBootstrap(): Promise<void> {
    // Idempotent : une seule planification, même avec plusieurs workers.
    await this.queue.upsertJobScheduler(
      "purge-auth-daily",
      { pattern: "0 3 * * *", tz: "Africa/Kinshasa" },
      { name: "purge-auth" },
    );
  }

  async process(): Promise<{ otp: number; sessions: number }> {
    const now = new Date();
    const [otp, sessions] = await this.prisma.$transaction([
      this.prisma.otpCode.deleteMany({
        where: { expiresAt: { lt: new Date(now.getTime() - DAY_MS) } },
      }),
      this.prisma.authSession.deleteMany({ where: { expiresAt: { lt: now } } }),
    ]);
    this.logger.log(`Purge : ${otp.count} codes OTP, ${sessions.count} sessions`);
    return { otp: otp.count, sessions: sessions.count };
  }
}
