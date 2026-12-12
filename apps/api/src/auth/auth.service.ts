import { Inject, Injectable } from "@nestjs/common";
import { isStaffRole } from "@cali/contracts";
import type { PrismaClient } from "@cali/db";
import { AuditService } from "../audit/audit.service.js";
import { AppError } from "../common/app-error.js";
import { PRISMA } from "../prisma/prisma.module.js";
import { OtpService } from "./otp.service.js";
import { type IssuedTokens, refreshInvalid, TokenService } from "./token.service.js";

export interface ClientInfo {
  ip: string;
  device: string | undefined;
}

@Injectable()
export class AuthService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    private readonly otp: OtpService,
    private readonly tokens: TokenService,
    private readonly audit: AuditService,
  ) {}

  /** Toujours la même réponse, que le numéro ait un compte ou non (pas d'énumération). */
  requestOtp(phone: string, client: ClientInfo): Promise<void> {
    return this.otp.request(phone, client.ip);
  }

  /**
   * Connexion étudiante par OTP. Premier passage = création du compte (rôle STUDENT).
   * Le personnel ne peut pas se connecter par OTP (mot de passe + TOTP obligatoires).
   */
  async verifyOtp(phone: string, code: string, client: ClientInfo): Promise<IssuedTokens> {
    await this.otp.verify(phone, code, client.ip);

    const user = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.user.findUnique({
        where: { phone },
        select: { id: true, status: true, deletedAt: true, roles: { select: { role: true } } },
      });
      if (existing) return { ...existing, created: false };
      const created = await tx.user.create({
        data: { phone, roles: { create: { role: "STUDENT" } } },
        select: { id: true, status: true, deletedAt: true, roles: { select: { role: true } } },
      });
      return { ...created, created: true };
    });

    if (user.status !== "ACTIVE" || user.deletedAt) {
      throw new AppError(403, "FORBIDDEN", "Compte désactivé, contactez CALI.");
    }
    if (user.roles.some((r) => isStaffRole(r.role))) {
      await this.audit.record({
        actorId: user.id,
        action: "auth.otp_refused_staff",
        entity: "user",
        entityId: user.id,
        ip: client.ip,
      });
      throw new AppError(403, "FORBIDDEN", "Le personnel se connecte avec mot de passe et TOTP.");
    }

    await this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    await this.audit.record({
      actorId: user.id,
      action: user.created ? "auth.signup" : "auth.login",
      entity: "user",
      entityId: user.id,
      ip: client.ip,
    });
    return this.tokens.issue(user.id, client.device);
  }

  async refresh(refreshToken: string | undefined, client: ClientInfo): Promise<IssuedTokens> {
    if (!refreshToken) throw refreshInvalid();
    const outcome = await this.tokens.rotate(refreshToken, client.device);
    if (outcome.ok) return outcome.tokens;
    if (outcome.reuse) {
      await this.audit.record({
        actorId: outcome.userId ?? null,
        action: "auth.refresh_reuse_detected",
        entity: "user",
        entityId: outcome.userId ?? null,
        ip: client.ip,
      });
    }
    throw refreshInvalid();
  }

  async logout(refreshToken: string | undefined, client: ClientInfo): Promise<void> {
    if (!refreshToken) return;
    const userId = await this.tokens.revokeByToken(refreshToken);
    if (userId) {
      await this.audit.record({
        actorId: userId,
        action: "auth.logout",
        entity: "user",
        entityId: userId,
        ip: client.ip,
      });
    }
  }
}
