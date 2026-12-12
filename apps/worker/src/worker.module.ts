import { BullModule } from "@nestjs/bullmq";
import { Module } from "@nestjs/common";
import { LoggerModule } from "nestjs-pino";
import { ConfigModule, WORKER_CONFIG, type WorkerConfig } from "./config/config.module.js";
import { MaintenanceModule } from "./maintenance/maintenance.module.js";
import { NotificationsModule } from "./notifications/notifications.module.js";

@Module({
  imports: [
    ConfigModule,
    LoggerModule.forRootAsync({
      inject: [WORKER_CONFIG],
      useFactory: (config: WorkerConfig) => ({ pinoHttp: { level: config.LOG_LEVEL } }),
    }),
    BullModule.forRootAsync({
      inject: [WORKER_CONFIG],
      useFactory: (config: WorkerConfig) => ({ connection: { url: config.REDIS_URL } }),
    }),
    NotificationsModule,
    MaintenanceModule,
  ],
})
export class WorkerModule {}
