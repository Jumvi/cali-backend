import { InjectQueue } from "@nestjs/bullmq";
import { Inject, Injectable, Logger } from "@nestjs/common";
import {
  type Contact,
  NOTIFICATIONS_QUEUE,
  type NotificationJob,
  type NotificationTemplate,
  type NotificationTemplates,
} from "@cali/contracts";
import type { PrismaClient } from "@cali/db";
import type { Queue } from "bullmq";
import { PRISMA } from "../prisma/prisma.module.js";

/** Dépose les SMS et e-mails dans la file : l'envoi réel est fait par le worker. */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @InjectQueue(NOTIFICATIONS_QUEUE) private readonly queue: Queue<NotificationJob>,
  ) {}

  async send<T extends NotificationTemplate>(
    contact: Contact,
    template: T,
    data: NotificationTemplates[T],
    userId?: string,
  ): Promise<void> {
    const [channel, to] =
      "phone" in contact ? (["SMS", contact.phone] as const) : (["EMAIL", contact.email] as const);
    const notification = await this.prisma.notification.create({
      data: { recipient: to, channel, template, userId: userId ?? null },
    });
    await this.queue.add(
      template,
      { notificationId: notification.id, channel, to, template, data } as NotificationJob,
      {
        attempts: 3,
        backoff: { type: "exponential", delay: 2000 },
        removeOnComplete: true, // codes et liens ne restent pas dans Valkey après envoi
        removeOnFail: { age: 3600 },
      },
    );
  }

  /**
   * Envoi sans attendre, pour les routes qui ne doivent pas révéler si un compte existe :
   * la durée de la réponse est la même. Un échec est journalisé.
   */
  sendDetached<T extends NotificationTemplate>(
    contact: Contact,
    template: T,
    data: NotificationTemplates[T],
    userId?: string,
  ): void {
    this.send(contact, template, data, userId).catch((error: unknown) => {
      this.logger.error({ err: error, template }, "Notification non déposée dans la file");
    });
  }
}
