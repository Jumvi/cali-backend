import { createHmac, randomBytes } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import type { Contact } from "@cali/contracts";
import type { Redis } from "ioredis";
import { AppError } from "../common/app-error.js";
import { APP_CONFIG, type AppConfig } from "../config/config.module.js";
import { REDIS } from "../redis/redis.module.js";

/** Données portées par chaque type de jeton. */
interface Payloads {
  signup: { contact: Contact };
  /** `state` : empreinte du mot de passe en place, pour qu'un lien périme dès qu'il change. */
  password_reset: { userId: string; state: string };
  email_verify: { userId: string; email: string };
}

const TTL_SEC: Record<keyof Payloads, number> = {
  signup: 15 * 60,
  password_reset: 30 * 60,
  email_verify: 24 * 3600,
};

/** Jetons à usage unique (étapes d'inscription, liens e-mail) : hachés, dans Valkey. */
@Injectable()
export class OneTimeTokenService {
  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async issue<P extends keyof Payloads>(purpose: P, payload: Payloads[P]): Promise<string> {
    const token = randomBytes(32).toString("base64url");
    await this.redis.set(this.key(purpose, token), JSON.stringify(payload), "EX", TTL_SEC[purpose]);
    return token;
  }

  /** Consomme le jeton (GETDEL, atomique) ; lève TOKEN_INVALID s'il est inconnu ou expiré. */
  async consume<P extends keyof Payloads>(purpose: P, token: string): Promise<Payloads[P]> {
    const raw = await this.redis.getdel(this.key(purpose, token));
    if (!raw) throw tokenInvalid();
    return JSON.parse(raw) as Payloads[P];
  }

  private key(purpose: string, token: string): string {
    const hash = createHmac("sha256", this.config.SESSION_PEPPER).update(token).digest("hex");
    return `ott:${purpose}:${hash}`;
  }
}

export function tokenInvalid(): AppError {
  return new AppError(401, "TOKEN_INVALID", "Lien ou étape expiré, recommencez.");
}
