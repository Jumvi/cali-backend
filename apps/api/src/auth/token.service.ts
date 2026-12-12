import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import type { PrismaClient } from "@cali/db";
import { AppError } from "../common/app-error.js";
import { APP_CONFIG, type AppConfig } from "../config/config.module.js";
import { PRISMA } from "../prisma/prisma.module.js";

export const ACCESS_TOKEN_TTL_SEC = 15 * 60;
export const REFRESH_TOKEN_TTL_SEC = 30 * 24 * 3600;
export const ACCESS_TOKEN_ISSUER = "cali-api";
export const ACCESS_TOKEN_AUDIENCE = "cali-app";

export interface IssuedTokens {
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
}

export type RefreshOutcome =
  | { ok: true; userId: string; tokens: IssuedTokens }
  | { ok: false; reuse: boolean; userId?: string };

/**
 * Jetons d'accès JWT (15 min) et refresh tokens ROTATIFS (30 jours, cookie httpOnly).
 * Seul un HMAC du refresh token est stocké. Réutiliser un refresh déjà échangé révoque
 * toute sa famille : un voleur et la victime sont déconnectés ensemble.
 */
@Injectable()
export class TokenService {
  constructor(
    private readonly jwt: JwtService,
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  hash(token: string): string {
    return createHmac("sha256", this.config.REFRESH_TOKEN_PEPPER).update(token).digest("hex");
  }

  async issue(
    userId: string,
    device: string | undefined,
    familyId: string = randomUUID(),
  ): Promise<IssuedTokens> {
    const refreshToken = randomBytes(32).toString("base64url");
    await this.prisma.refreshToken.create({
      data: {
        userId,
        familyId,
        tokenHash: this.hash(refreshToken),
        device: device?.slice(0, 200) ?? null,
        expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_SEC * 1000),
      },
    });
    return {
      accessToken: await this.signAccess(userId),
      expiresIn: ACCESS_TOKEN_TTL_SEC,
      refreshToken,
    };
  }

  signAccess(userId: string): Promise<string> {
    return this.jwt.signAsync(
      { sub: userId },
      {
        algorithm: "HS256",
        expiresIn: ACCESS_TOKEN_TTL_SEC,
        issuer: ACCESS_TOKEN_ISSUER,
        audience: ACCESS_TOKEN_AUDIENCE,
      },
    );
  }

  async rotate(refreshToken: string, device: string | undefined): Promise<RefreshOutcome> {
    const current = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: this.hash(refreshToken) },
      include: { user: { select: { status: true, deletedAt: true } } },
    });
    if (!current) return { ok: false, reuse: false };

    if (current.revokedAt) {
      await this.revokeFamily(current.familyId);
      return { ok: false, reuse: true, userId: current.userId };
    }
    if (
      current.expiresAt < new Date() ||
      current.user.status !== "ACTIVE" ||
      current.user.deletedAt
    ) {
      return { ok: false, reuse: false };
    }

    // Révocation conditionnelle : deux échanges simultanés du même jeton = réutilisation.
    const { count } = await this.prisma.refreshToken.updateMany({
      where: { id: current.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (count === 0) {
      await this.revokeFamily(current.familyId);
      return { ok: false, reuse: true, userId: current.userId };
    }

    const tokens = await this.issue(current.userId, device, current.familyId);
    return { ok: true, userId: current.userId, tokens };
  }

  async revokeByToken(refreshToken: string): Promise<string | null> {
    const current = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: this.hash(refreshToken) },
      select: { familyId: true, userId: true },
    });
    if (!current) return null;
    await this.revokeFamily(current.familyId);
    return current.userId;
  }

  private async revokeFamily(familyId: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}

export function refreshInvalid(): AppError {
  return new AppError(401, "REFRESH_INVALID", "Session expirée, reconnectez-vous.");
}
