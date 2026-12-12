import { BullModule } from "@nestjs/bullmq";
import { Module } from "@nestjs/common";
import { NotificationsService } from "./notifications.service.js";
import { NOTIFICATIONS_QUEUE } from "@cali/contracts";

@Module({
  imports: [BullModule.registerQueue({ name: NOTIFICATIONS_QUEUE })],
  providers: [NotificationsService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
