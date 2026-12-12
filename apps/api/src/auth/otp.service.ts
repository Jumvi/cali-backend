import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import type { OtpPurpose, PrismaClient } from "@cali/db";
import { AppError } from "../common/app-error.js";
import { RateLimitService } from "../common/rate-limit.service.js";
import { PRISMA } from "../prisma/prisma.module.js";

export const OTP_TTL_SEC = 5 * 60;
export const OTP_MAX_ATTEMPTS = 5;

export function hashOtp(code: string, salt: string): string {
  return createHash("sha256").update(`${salt}:${code}`).digest("hex");
}

/**
 * Codes SMS à usage unique (dossier §5.1) : 6 chiffres aléatoires (CSPRNG), stockés
 * hachés et salés, valables 5 minutes, 5 essais, un seul code actif par sujet et par usage.
 * Le « sujet » est le contact (inscription) ou l'identifiant saisi (connexion, mot de passe),
 * même inconnu : les réponses sont alors les mêmes qu'un compte existe ou non.
 */
@Injectable()
export class OtpService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    private readonly rateLimit: RateLimitService,
  ) {}

  /** Crée un code et le renvoie ; l'appelant décide s'il faut l'envoyer. */
  async create(purpose: OtpPurpose, subject: string, ip: string): Promise<string> {
    await this.rateLimit.consume([
      { key: `otp:send:${purpose}:${subject}`, max: 1, windowSec: 60 },
      { key: `otp:send-h:${purpose}:${subject}`, max: 5, windowSec: 3600 },
      { key: `otp:send-ip:${ip}`, max: 20, windowSec: 3600 },
    ]);

    const code = randomInt(0, 1_000_000).toString().padStart(6, "0");
    const salt = randomBytes(16).toString("hex");
    await this.prisma.$transaction([
      // Un seul code actif : les précédents sont invalidés.
      this.prisma.otpCode.updateMany({
        where: { purpose, subject, usedAt: null },
        data: { usedAt: new Date() },
      }),
      this.prisma.otpCode.create({
        data: {
          purpose,
          subject,
          salt,
          codeHash: hashOtp(code, salt),
          expiresAt: new Date(Date.now() + OTP_TTL_SEC * 1000),
        },
      }),
    ]);
    return code;
  }

  /** Lève OTP_INVALID ou OTP_EXPIRED ; le code est consommé en cas de succès. */
  async verify(purpose: OtpPurpose, subject: string, code: string, ip: string): Promise<void> {
    await this.rateLimit.consume([
      { key: `otp:verify-ip:${ip}`, max: 30, windowSec: 600 },
      { key: `otp:verify:${purpose}:${subject}`, max: 10, windowSec: 600 },
    ]);

    const otp = await this.prisma.otpCode.findFirst({
      where: { purpose, subject, usedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: "desc" },
    });
    if (!otp) throw expired();

    // Incrément atomique et borné du compteur d'essais.
    const { count } = await this.prisma.otpCode.updateMany({
      where: { id: otp.id, usedAt: null, attempts: { lt: OTP_MAX_ATTEMPTS } },
      data: { attempts: { increment: 1 } },
    });
    if (count === 0) throw expired();

    const expected = Buffer.from(otp.codeHash, "hex");
    const given = Buffer.from(hashOtp(code, otp.salt), "hex");
    if (expected.length === given.length && timingSafeEqual(expected, given)) {
      const used = await this.prisma.otpCode.updateMany({
        where: { id: otp.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      if (used.count === 1) return;
      throw expired();
    }

    if (otp.attempts + 1 >= OTP_MAX_ATTEMPTS) {
      await this.prisma.otpCode.update({ where: { id: otp.id }, data: { usedAt: new Date() } });
      throw expired();
    }
    throw new AppError(401, "OTP_INVALID", "Code incorrect.");
  }
}

function expired(): AppError {
  return new AppError(401, "OTP_EXPIRED", "Code expiré ou déjà utilisé, demandez-en un nouveau.");
}
