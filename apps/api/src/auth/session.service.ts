import { createHmac, randomBytes } from "node:crypto";
import { Inject, Injectable, Logger } from "@nestjs/common";
import { isStaffRole } from "@cali/contracts";
import type { PrismaClient, SessionKind } from "@cali/db";
import type { Redis } from "ioredis";
import { APP_CONFIG, type AppConfig } from "../config/config.module.js";
import { PRISMA } from "../prisma/prisma.module.js";
import { REDIS } from "../redis/redis.module.js";
import type { RoleGrant } from "./auth.types.js";
import { SESSION_TTL_SEC } from "./session-cookie.js";

const CACHE_TTL_SEC = 60;
/** Une session étudiante active est prolongée au plus une fois par jour. */
const RENEW_AFTER_MS = 24 * 3600 * 1000;
/** Marqueurs écrits dans le cache à la place d'une session. */
const REVOKED = "revoked";
const STALE = "stale";

export interface ClientInfo {
  ip: string;
  device: string | undefined;
}

export interface IssuedSession {
  token: string;
  expiresAt: Date;
}

interface SessionData {
  sessionId: string;
  userId: string;
  kind: SessionKind;
  /** Horodatages en millisecondes (sérialisés en JSON dans le cache). */
  expiresAt: number;
  lastSeenAt: number;
  roles: RoleGrant[];
}

export interface ResolvedSession extends SessionData {
  /** Présent si la session vient d'être prolongée : le cookie doit l'être aussi. */
  renewedUntil?: Date;
}

/**
 * Sessions en base (seul un HMAC du jeton est stocké) avec un cache Valkey d'une minute.
 * Une révocation écrit un marqueur dans le cache : elle vaut dès la requête suivante.
 * Si Valkey est indisponible, la base fait foi.
 */
@Injectable()
export class SessionService {
  private readonly logger = new Logger(SessionService.name);

  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async create(userId: string, kind: SessionKind, client: ClientInfo): Promise<IssuedSession> {
    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + SESSION_TTL_SEC[kind] * 1000);
    await this.prisma.authSession.create({
      data: {
        userId,
        kind,
        tokenHash: this.hash(token),
        device: client.device?.slice(0, 200) ?? null,
        ip: client.ip,
        expiresAt,
      },
    });
    return { token, expiresAt };
  }

  /** Session valide d'un compte actif, sinon `null`. */
  async resolve(token: string): Promise<ResolvedSession | null> {
    const hash = this.hash(token);
    const cached = await this.readCache(hash);
    if (cached === REVOKED) return null;
    const session = cached ?? (await this.load(hash));
    if (!session || session.expiresAt <= Date.now()) return null;

    // Un compte devenu « personnel » ne garde pas une session ouverte sans TOTP.
    if (session.kind !== "STAFF" && session.roles.some((r) => isStaffRole(r.role))) return null;

    if (session.kind === "STUDENT" && Date.now() - session.lastSeenAt > RENEW_AFTER_MS) {
      return this.renew(hash, session);
    }
    return session;
  }

  async revoke(token: string): Promise<{ userId: string } | null> {
    const tokenHash = this.hash(token);
    const session = await this.prisma.authSession.findUnique({
      where: { tokenHash },
      select: { userId: true, revokedAt: true },
    });
    if (!session || session.revokedAt) return null;
    await this.prisma.authSession.updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await this.mark([tokenHash], REVOKED);
    return { userId: session.userId };
  }

  /** Déconnexion de partout. À appeler aussi lors de la suspension d'un compte. */
  async revokeAll(userId: string, exceptSessionId?: string): Promise<void> {
    const where = {
      userId,
      revokedAt: null,
      ...(exceptSessionId !== undefined && { id: { not: exceptSessionId } }),
    };
    const sessions = await this.prisma.authSession.findMany({
      where,
      select: { id: true, tokenHash: true },
    });
    await this.prisma.authSession.updateMany({
      where: { id: { in: sessions.map((s) => s.id) } },
      data: { revokedAt: new Date() },
    });
    await this.mark(
      sessions.map((s) => s.tokenHash),
      REVOKED,
    );
  }

  /** À appeler après tout changement de rôle : les sessions relisent la base. */
  async refreshRoles(userId: string): Promise<void> {
    const sessions = await this.prisma.authSession.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { tokenHash: true },
    });
    await this.mark(
      sessions.map((s) => s.tokenHash),
      STALE,
    );
  }

  private hash(token: string): string {
    return createHmac("sha256", this.config.SESSION_PEPPER).update(token).digest("hex");
  }

  private async load(hash: string): Promise<SessionData | null> {
    const row = await this.prisma.authSession.findUnique({
      where: { tokenHash: hash },
      include: {
        user: {
          select: {
            status: true,
            deletedAt: true,
            roles: { select: { role: true, campusId: true } },
          },
        },
      },
    });
    if (!row || row.revokedAt || row.user.status !== "ACTIVE" || row.user.deletedAt) return null;
    const session: SessionData = {
      sessionId: row.id,
      userId: row.userId,
      kind: row.kind,
      expiresAt: row.expiresAt.getTime(),
      lastSeenAt: row.lastSeenAt.getTime(),
      roles: row.user.roles,
    };
    // NX : ne remplace jamais un marqueur posé pendant la lecture en base.
    await this.tryCache(() =>
      this.redis.set(key(hash), JSON.stringify(session), "EX", CACHE_TTL_SEC, "NX"),
    );
    return session;
  }

  private async renew(hash: string, session: SessionData): Promise<ResolvedSession | null> {
    const now = new Date();
    const renewedUntil = new Date(now.getTime() + SESSION_TTL_SEC[session.kind] * 1000);
    const { count } = await this.prisma.authSession.updateMany({
      where: { id: session.sessionId, revokedAt: null },
      data: { lastSeenAt: now, expiresAt: renewedUntil },
    });
    if (count === 0) return null;
    await this.mark([hash], STALE);
    return {
      ...session,
      lastSeenAt: now.getTime(),
      expiresAt: renewedUntil.getTime(),
      renewedUntil,
    };
  }

  private async readCache(hash: string): Promise<SessionData | typeof REVOKED | null> {
    const raw = await this.tryCache(() => this.redis.get(key(hash)));
    if (!raw || raw === STALE) return null;
    return raw === REVOKED ? REVOKED : (JSON.parse(raw) as SessionData);
  }

  private async mark(hashes: string[], marker: typeof REVOKED | typeof STALE): Promise<void> {
    if (hashes.length === 0) return;
    // STALE bloque le cache quelques secondes, le temps des lectures en base déjà en cours.
    const ttl = marker === REVOKED ? CACHE_TTL_SEC * 2 : 5;
    await this.tryCache(async () => {
      const multi = this.redis.multi();
      for (const hash of hashes) multi.set(key(hash), marker, "EX", ttl);
      await multi.exec();
    });
  }

  private async tryCache<T>(operation: () => Promise<T>): Promise<T | null> {
    try {
      return await operation();
    } catch (error) {
      this.logger.warn({ err: error }, "Cache des sessions indisponible, lecture en base");
      return null;
    }
  }
}

function key(hash: string): string {
  return `sess:${hash}`;
}
