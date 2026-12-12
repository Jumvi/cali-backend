import { Inject, Injectable } from "@nestjs/common";
import type { Redis } from "ioredis";
import { REDIS } from "../redis/redis.module.js";
import { AppError } from "./app-error.js";

export interface Limit {
  key: string;
  max: number;
  windowSec: number;
}

/**
 * Limitation de débit partagée (Valkey/Redis) : fenêtre fixe INCR + EXPIRE.
 * Partagée entre toutes les instances de l'API (contrairement à un compteur mémoire).
 */
@Injectable()
export class RateLimitService {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  /** Consomme une unité sur chaque limite ; lève RATE_LIMITED à la première dépassée. */
  async consume(limits: Limit[]): Promise<void> {
    for (const { key, max, windowSec } of limits) {
      const redisKey = `rl:${key}`;
      const results = await this.redis
        .multi()
        .incr(redisKey)
        .expire(redisKey, windowSec, "NX")
        .ttl(redisKey)
        .exec();
      const count = Number(results?.[0]?.[1] ?? 0);
      const ttl = Number(results?.[2]?.[1] ?? windowSec);
      if (count > max) {
        throw new AppError(429, "RATE_LIMITED", "Trop de tentatives, réessayez plus tard.", {
          retryAfter: Math.max(ttl, 1),
        });
      }
    }
  }
}
