import { InjectQueue, Processor, WorkerHost } from "@nestjs/bullmq";
import { Inject, Logger, type OnApplicationBootstrap } from "@nestjs/common";
import { MAINTENANCE_QUEUE } from "@cali/contracts";
import type { PrismaClient } from "@cali/db";
import type { Queue } from "bullmq";
import { PRISMA } from "../config/config.module.js";

const DAY_MS = 24 * 3600 * 1000;

/** Purge quotidienne (dossier §7.2) : codes OTP et refresh tokens expirés. */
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

  async process(): Promise<{ otp: number; refresh: number }> {
    const now = new Date();
    const [otp, refresh] = await this.prisma.$transaction([
      this.prisma.otpCode.deleteMany({
        where: { expiresAt: { lt: new Date(now.getTime() - DAY_MS) } },
      }),
      this.prisma.refreshToken.deleteMany({ where: { expiresAt: { lt: now } } }),
    ]);
    this.logger.log(`Purge : ${otp.count} codes OTP, ${refresh.count} refresh tokens`);
    return { otp: otp.count, refresh: refresh.count };
  }
}
