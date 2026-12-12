import { BullModule } from "@nestjs/bullmq";
import { Module } from "@nestjs/common";
import { NOTIFICATIONS_QUEUE } from "@cali/contracts";
import { WORKER_CONFIG, type WorkerConfig } from "../config/config.module.js";
import { ConsoleSmsProvider } from "./console-sms.provider.js";
import { EmailSender } from "./email-sender.js";
import { SMS_PROVIDER, type SmsProvider } from "./sms-provider.js";
import { NotificationsProcessor } from "./notifications.processor.js";

@Module({
  imports: [BullModule.registerQueue({ name: NOTIFICATIONS_QUEUE })],
  providers: [
    {
      provide: EmailSender,
      inject: [WORKER_CONFIG],
      useFactory: (config: WorkerConfig) => new EmailSender(config.SMTP_URL, config.MAIL_FROM),
    },
    {
      provide: SMS_PROVIDER,
      inject: [WORKER_CONFIG, EmailSender],
      useFactory: (config: WorkerConfig, email: EmailSender): SmsProvider => {
        const factories: Record<WorkerConfig["SMS_PROVIDER"], () => SmsProvider> = {
          console: () => new ConsoleSmsProvider(email),
        };
        return factories[config.SMS_PROVIDER]();
      },
    },
    NotificationsProcessor,
  ],
})
export class NotificationsModule {}
