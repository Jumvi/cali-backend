import { InjectQueue } from "@nestjs/bullmq";
import { Inject, Injectable } from "@nestjs/common";
import type { PrismaClient } from "@cali/db";
import type { Queue } from "bullmq";
import { PRISMA } from "../prisma/prisma.module.js";
import { NOTIFICATIONS_QUEUE, type SmsJob } from "@cali/contracts";

/** Dépose les SMS et e-mails dans la file : l'envoi réel est fait par le worker. */
@Injectable()
export class NotificationsService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @InjectQueue(NOTIFICATIONS_QUEUE) private readonly queue: Queue<SmsJob>,
  ) {}

  async sendOtp(phone: string, code: string): Promise<void> {
    const notification = await this.prisma.notification.create({
      data: { recipient: phone, channel: "SMS", template: "otp" },
    });
    await this.queue.add(
      "sms",
      { notificationId: notification.id, to: phone, template: "otp", data: { code } },
      {
        attempts: 3,
        backoff: { type: "exponential", delay: 2000 },
        removeOnComplete: true, // le code ne reste pas dans Valkey après envoi
        removeOnFail: { age: 3600 },
      },
    );
  }
}
