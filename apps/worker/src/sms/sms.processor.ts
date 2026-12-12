import { Processor, WorkerHost } from "@nestjs/bullmq";
import { Inject, Logger } from "@nestjs/common";
import { NOTIFICATIONS_QUEUE, type SmsJob } from "@cali/contracts";
import type { PrismaClient } from "@cali/db";
import type { Job } from "bullmq";
import { PRISMA } from "../config/config.module.js";
import { renderSms, SMS_PROVIDER, type SmsProvider } from "./sms-provider.js";

/** Envoie les SMS déposés par l'API ; 3 essais avec délai exponentiel (définis par l'API). */
@Processor(NOTIFICATIONS_QUEUE, { concurrency: 5 })
export class SmsProcessor extends WorkerHost {
  private readonly logger = new Logger(SmsProcessor.name);

  constructor(
    @Inject(SMS_PROVIDER) private readonly provider: SmsProvider,
    @Inject(PRISMA) private readonly prisma: PrismaClient,
  ) {
    super();
  }

  async process(job: Job<SmsJob>): Promise<void> {
    const { notificationId, to, template, data } = job.data;
    try {
      await this.provider.send(to, renderSms(template, data));
      await this.prisma.notification.update({
        where: { id: notificationId },
        data: { status: "SENT", attempts: { increment: 1 }, error: null },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const final = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
      await this.prisma.notification.update({
        where: { id: notificationId },
        data: {
          status: final ? "FAILED" : "QUEUED",
          attempts: { increment: 1 },
          error: message.slice(0, 500),
        },
      });
      this.logger.warn(`SMS ${notificationId} en échec (${this.provider.name}) : ${message}`);
      throw error;
    }
  }
}
