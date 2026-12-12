import { Controller, Get, HttpException, Inject } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { PrismaClient } from "@cali/db";
import type { Redis } from "ioredis";
import { z } from "zod";
import { Public } from "../auth/decorators.js";
import { Doc } from "../common/openapi.js";
import { PRISMA } from "../prisma/prisma.module.js";
import { REDIS } from "../redis/redis.module.js";

const state = z.enum(["up", "down"]);
const healthSchema = z.object({ status: state, database: state, redis: state });

/** Sonde de supervision (toutes les minutes) et smoke test du déploiement. */
@ApiTags("health")
@Public()
@Controller("health")
export class HealthController {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  @Doc("État de l'API, de la base et de Valkey", {
    response: healthSchema,
    errors: { 503: ["INTERNAL"] },
  })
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
