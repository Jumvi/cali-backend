import { Controller, Get, HttpException, Inject } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { PrismaClient } from "@cali/db";
import type { Redis } from "ioredis";
import { Public } from "../auth/decorators.js";
import { PRISMA } from "../prisma/prisma.module.js";
import { REDIS } from "../redis/redis.module.js";

/** Sonde de supervision (toutes les minutes) et smoke test du déploiement. */
@ApiTags("health")
@Public()
@Controller("health")
export class HealthController {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  @Get()
  async check() {
    const [db, cache] = await Promise.allSettled([
      this.prisma.$queryRaw`SELECT 1`,
      this.redis.ping(),
    ]);
    const status = {
      database: db.status === "fulfilled" ? "up" : "down",
      redis: cache.status === "fulfilled" ? "up" : "down",
    };
    if (status.database === "down" || status.redis === "down") {
      throw new HttpException({ status: "down", ...status }, 503);
    }
    return { status: "up", ...status };
  }
}
