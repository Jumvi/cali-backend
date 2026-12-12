import { BullModule } from "@nestjs/bullmq";
import { Module } from "@nestjs/common";
import { MAINTENANCE_QUEUE } from "@cali/contracts";
import { MaintenanceProcessor } from "./maintenance.processor.js";

@Module({
  imports: [BullModule.registerQueue({ name: MAINTENANCE_QUEUE })],
  providers: [MaintenanceProcessor],
})
export class MaintenanceModule {}
