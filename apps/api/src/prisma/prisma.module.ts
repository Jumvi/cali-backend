import { Global, Inject, Injectable, Module, type OnModuleDestroy } from "@nestjs/common";
import { createPrismaClient, type PrismaClient } from "@cali/db";
import { APP_CONFIG, type AppConfig } from "../config/config.module.js";

export const PRISMA = Symbol("PRISMA");

@Injectable()
class PrismaLifecycle implements OnModuleDestroy {
  constructor(@Inject(PRISMA) private readonly prisma: PrismaClient) {}
  async onModuleDestroy(): Promise<void> {
    await this.prisma.$disconnect();
  }
}

@Global()
@Module({
  providers: [
    {
      provide: PRISMA,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig): PrismaClient => createPrismaClient(config.DATABASE_URL),
    },
    PrismaLifecycle,
  ],
  exports: [PRISMA],
})
export class PrismaModule {}
