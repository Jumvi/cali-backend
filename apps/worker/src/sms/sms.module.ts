import { BullModule } from "@nestjs/bullmq";
import { Module } from "@nestjs/common";
import { NOTIFICATIONS_QUEUE } from "@cali/contracts";
import { WORKER_CONFIG, type WorkerConfig } from "../config/config.module.js";
import { ConsoleSmsProvider } from "./console-sms.provider.js";
import { SMS_PROVIDER, type SmsProvider } from "./sms-provider.js";
import { SmsProcessor } from "./sms.processor.js";

@Module({
  imports: [BullModule.registerQueue({ name: NOTIFICATIONS_QUEUE })],
  providers: [
    {
      provide: SMS_PROVIDER,
      inject: [WORKER_CONFIG],
      useFactory: (config: WorkerConfig): SmsProvider => {
        const factories: Record<WorkerConfig["SMS_PROVIDER"], () => SmsProvider> = {
          console: () => new ConsoleSmsProvider(config.SMTP_URL, config.MAIL_FROM),
        };
        return factories[config.SMS_PROVIDER]();
      },
    },
    SmsProcessor,
  ],
})
export class SmsModule {}
