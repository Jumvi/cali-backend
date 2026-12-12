import { Inject, Injectable } from "@nestjs/common";
import type { Redis } from "ioredis";
import { APP_CONFIG, type AppConfig } from "../config/config.module.js";
import { REDIS } from "../redis/redis.module.js";
import { decryptSecret, matchTotp, TOTP_STEP_SEC } from "./totp.js";

@Injectable()
export class TotpService {
  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** Vérifie le code ; chaque code ne sert qu'une fois (rejeu refusé). */
  async verify(userId: string, secretEnc: string, code: string): Promise<boolean> {
    const step = matchTotp(decryptSecret(secretEnc, this.config.TOTP_ENC_KEY, userId), code);
    if (step === null) return false;
    const key = `totp:${userId}:${step}`;
    return (await this.redis.set(key, "1", "EX", TOTP_STEP_SEC * 4, "NX")) === "OK";
  }
}
