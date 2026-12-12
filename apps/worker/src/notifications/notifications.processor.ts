import { Processor, WorkerHost } from "@nestjs/bullmq";
import { Inject, Logger } from "@nestjs/common";
import { NOTIFICATIONS_QUEUE, type NotificationJob } from "@cali/contracts";
import type { PrismaClient } from "@cali/db";
import type { Job } from "bullmq";
import { PRISMA } from "../config/config.module.js";
import { EmailSender } from "./email-sender.js";
import { SMS_PROVIDER, type SmsProvider } from "./sms-provider.js";
import { render } from "./templates.js";

/** Envoie les SMS et e-mails déposés par l'API ; 3 essais avec délai exponentiel (définis par l'API). */
@Processor(NOTIFICATIONS_QUEUE, { concurrency: 5 })
export class NotificationsProcessor extends WorkerHost {
  private readonly logger = new Logger(NotificationsProcessor.name);

  constructor(
    @Inject(SMS_PROVIDER) private readonly sms: SmsProvider,
    private readonly email: EmailSender,
    @Inject(PRISMA) private readonly prisma: PrismaClient,
  ) {
    super();
  }

  async process(job: Job<NotificationJob>): Promise<void> {
    const { notificationId, channel, to } = job.data;
    try {
      const message = render(job.data);
      if (channel === "SMS") await this.sms.send(to, message.text);
      else await this.email.send(to, message);
      await this.prisma.notification.update({
        where: { id: notificationId },
        data: { status: "SENT", sentAt: new Date(), attempts: { increment: 1 }, error: null },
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
      this.logger.warn(`${channel} ${notificationId} en échec : ${message}`);
      throw error;
    }
  }
}
