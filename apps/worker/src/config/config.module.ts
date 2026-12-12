import { Global, Module } from "@nestjs/common";
import { createPrismaClient, type PrismaClient } from "@cali/db";
import { loadEnv, type Env } from "./env.js";

export const WORKER_CONFIG = Symbol("WORKER_CONFIG");
export const PRISMA = Symbol("PRISMA");
export type WorkerConfig = Env;

@Global()
@Module({
  providers: [
    { provide: WORKER_CONFIG, useFactory: (): WorkerConfig => loadEnv() },
    {
      provide: PRISMA,
      inject: [WORKER_CONFIG],
      useFactory: (config: WorkerConfig): PrismaClient => createPrismaClient(config.DATABASE_URL),
    },
  ],
  exports: [WORKER_CONFIG, PRISMA],
})
export class ConfigModule {}
