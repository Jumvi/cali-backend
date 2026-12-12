import { createHash } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import {
  type Contact,
  isStaffRole,
  type LoginCodeVerify,
  type LoginPassword,
  type PasswordForgot,
  type PasswordReset,
  type SignupComplete,
  type SignupVerify,
  type SignupVerifyResponse,
} from "@cali/contracts";
import { nextCaliId, Prisma, type PrismaClient } from "@cali/db";
import { AuditService } from "../audit/audit.service.js";
import { AppError } from "../common/app-error.js";
import { RateLimitService } from "../common/rate-limit.service.js";
import { APP_CONFIG, type AppConfig } from "../config/config.module.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { PRISMA } from "../prisma/prisma.module.js";
import { OneTimeTokenService, tokenInvalid } from "./one-time-token.service.js";
import { OtpService } from "./otp.service.js";
import { PasswordService } from "./password.service.js";
import { type ClientInfo, type IssuedSession, SessionService } from "./session.service.js";
import { TotpService } from "./totp.service.js";

const accountSelect = {
  id: true,
  loginId: true,
  phone: true,
  email: true,
  status: true,
  deletedAt: true,
  passwordHash: true,
  totpSecretEnc: true,
  roles: { select: { role: true } },
} satisfies Prisma.UserSelect;
type Account = Prisma.UserGetPayload<{ select: typeof accountSelect }>;

export interface OpenedSession extends IssuedSession {
  identifier: string;
}

@Injectable()
export class AuthService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly otp: OtpService,
    private readonly tokens: OneTimeTokenService,
    private readonly sessions: SessionService,
    private readonly passwords: PasswordService,
    private readonly totp: TotpService,
    private readonly rateLimit: RateLimitService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  // ───────────── Création de compte ─────────────

  /** Même réponse que le contact ait un compte ou non : le code est envoyé dans les deux cas. */
  async requestSignupCode(contact: Contact, client: ClientInfo): Promise<void> {
    const code = await this.otp.create("SIGNUP", contactValue(contact), client.ip);
    await this.notifications.send(contact, "otp", { code });
  }

  /** Le contact est prouvé par le code : on peut dire s'il a déjà un compte. */
  async verifySignupCode(input: SignupVerify, client: ClientInfo): Promise<SignupVerifyResponse> {
    const contact: Contact = "phone" in input ? { phone: input.phone } : { email: input.email };
    await this.otp.verify("SIGNUP", contactValue(contact), input.code, client.ip);
    const existing = await this.prisma.user.findUnique({
      where: contact,
      select: { loginId: true },
    });
    if (existing) return { status: "existing", identifier: existing.loginId };
    return { status: "verified", signupToken: await this.tokens.issue("signup", { contact }) };
  }

  async completeSignup(input: SignupComplete, client: ClientInfo): Promise<OpenedSession> {
    const { contact } = await this.tokens.consume("signup", input.signupToken);
    const { firstName, lastName } = input;
    const passwordHash = input.password ? await this.passwords.hash(input.password) : null;

    const user = await this.prisma
      .$transaction(async (tx) => {
        const loginId = await nextCaliId(tx);
        return tx.user.create({
          data: {
            ...contact,
            loginId,
            firstName,
            lastName,
            passwordHash,
            roles: { create: { role: "STUDENT" } },
            ...(input.accountType === "student" && {
              student: { create: { studentNo: loginId, firstName, lastName } },
            }),
          },
          select: accountSelect,
        });
      })
      .catch((error: unknown) => {
        throw isUniqueViolation(error) ? contactTaken() : error;
      });

    await this.record("auth.signup", user, client);
    await this.notifications.send(
      contact,
      "account_created",
      { identifier: user.loginId },
      user.id,
    );
    return this.open(user, client);
  }

  // ───────────── Connexion ─────────────

  async requestLoginCode(identifier: string, client: ClientInfo): Promise<void> {
    const code = await this.otp.create("LOGIN", identifier, client.ip);
    const account = await this.find(identifier);
    if (!account || !isActive(account)) return;
    if (isStaff(account)) {
      await this.record("auth.otp_refused_staff", account, client);
      return;
    }
    const contact = contactOf(account);
    if (contact) this.notifications.sendDetached(contact, "otp", { code }, account.id);
  }

  async loginWithCode(input: LoginCodeVerify, client: ClientInfo): Promise<OpenedSession> {
    await this.limitLogin("code", input.identifier, client);
    await this.otp.verify("LOGIN", input.identifier, input.code, client.ip);
    const account = await this.find(input.identifier);
    if (!account || isStaff(account)) throw credentialsInvalid();
    return this.login(account, client);
  }

  async loginWithPassword(input: LoginPassword, client: ClientInfo): Promise<OpenedSession> {
    await this.limitLogin("password", input.identifier, client);
    const account = await this.find(input.identifier);
    const valid = await this.passwords.verify(account?.passwordHash, input.password);
    if (!account || !valid) {
      if (account) await this.record("auth.login_failed", account, client);
      throw credentialsInvalid();
    }
    if (isStaff(account) && isActive(account)) {
      if (!account.totpSecretEnc) {
        throw new AppError(403, "FORBIDDEN", "Compte du personnel sans TOTP, contactez un admin.");
      }
      if (!input.totp) {
        throw new AppError(
          401,
          "TOTP_REQUIRED",
          "Code de l'application d'authentification requis.",
        );
      }
      if (!(await this.totp.verify(account.id, account.totpSecretEnc, input.totp))) {
        await this.record("auth.totp_failed", account, client);
        throw credentialsInvalid();
      }
    }
    return this.login(account, client);
  }

  async logout(token: string | undefined, client: ClientInfo): Promise<void> {
    const revoked = token ? await this.sessions.revoke(token) : null;
    if (!revoked) return;
    await this.audit.record({
      actorId: revoked.userId,
      action: "auth.logout",
      entity: "user",
      entityId: revoked.userId,
      ip: client.ip,
    });
  }

  async logoutAll(userId: string, client: ClientInfo): Promise<void> {
    await this.sessions.revokeAll(userId);
    await this.audit.record({
      actorId: userId,
      action: "auth.logout_all",
      entity: "user",
      entityId: userId,
      ip: client.ip,
    });
  }

  // ───────────── Identifiant et mot de passe oubliés ─────────────

  /** Toujours la même réponse ; l'identifiant n'est envoyé qu'au contact vérifié du compte. */
  async recoverIdentifier(contact: Contact, client: ClientInfo): Promise<void> {
    const subject = contactValue(contact);
    await this.rateLimit.consume([
      { key: `recover:${subject}`, max: 1, windowSec: 60 },
      { key: `recover-h:${subject}`, max: 5, windowSec: 3600 },
      { key: `recover-ip:${client.ip}`, max: 20, windowSec: 3600 },
    ]);
    const user = await this.prisma.user.findUnique({ where: contact, select: accountSelect });
    if (!user || !isActive(user)) return;
    this.notifications.sendDetached(
      contact,
      "identifier_reminder",
      { identifier: user.loginId },
      user.id,
    );
  }

  /** Personnel : lien par e-mail uniquement. Autres : code SMS, ou lien par e-mail. */
  async forgotPassword(input: PasswordForgot, client: ClientInfo): Promise<void> {
    const code = await this.otp.create("PASSWORD_RESET", input.identifier, client.ip);
    const account = await this.find(input.identifier);
    if (!account || !isActive(account)) return;

    const byEmail = isStaff(account) || input.channel === "email" || !account.phone;
    if (!byEmail && account.phone) {
      this.notifications.sendDetached({ phone: account.phone }, "otp", { code }, account.id);
    } else if (account.email) {
      const token = await this.tokens.issue("password_reset", {
        userId: account.id,
        state: passwordState(account),
      });
      const url = this.link("/connexion/mot-de-passe", token);
      this.notifications.sendDetached(
        { email: account.email },
        "password_reset",
        { url },
        account.id,
      );
    }
  }

  async resetPassword(input: PasswordReset, client: ClientInfo): Promise<void> {
    const account = await this.accountForReset(input, client);
    await this.prisma.user.update({
      where: { id: account.id },
      data: { passwordHash: await this.passwords.hash(input.newPassword) },
    });
    await this.sessions.revokeAll(account.id);
    await this.record("auth.password_reset", account, client);
  }

  private async accountForReset(input: PasswordReset, client: ClientInfo): Promise<Account> {
    if ("token" in input) {
      const { userId, state } = await this.tokens.consume("password_reset", input.token);
      const account = await this.prisma.user.findUnique({
        where: { id: userId },
        select: accountSelect,
      });
      if (!account || !isActive(account) || passwordState(account) !== state) throw tokenInvalid();
      return account;
    }
    await this.otp.verify("PASSWORD_RESET", input.identifier, input.code, client.ip);
    const account = await this.find(input.identifier);
    if (!account || !isActive(account) || isStaff(account)) throw credentialsInvalid();
    return account;
  }

  // ───────────── Compte connecté ─────────────

  /** Première définition ou changement ; les autres appareils sont déconnectés. */
  async changePassword(
    user: { id: string; sessionId: string },
    currentPassword: string | undefined,
    newPassword: string,
    client: ClientInfo,
  ): Promise<void> {
    await this.rateLimit.consume([{ key: `password:${user.id}`, max: 10, windowSec: 600 }]);
    const account = await this.prisma.user.findUniqueOrThrow({
      where: { id: user.id },
      select: accountSelect,
    });
    if (
      account.passwordHash &&
      !(await this.passwords.verify(account.passwordHash, currentPassword ?? ""))
    ) {
      throw new AppError(403, "CREDENTIALS_INVALID", "Mot de passe actuel incorrect.");
    }
    await this.prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: await this.passwords.hash(newPassword) },
    });
    await this.sessions.revokeAll(user.id, user.sessionId);
    await this.record("auth.password_changed", account, client);
  }

  /** L'e-mail n'est enregistré qu'après le clic : `user.email` est toujours vérifié. */
  async requestEmail(userId: string, email: string): Promise<void> {
    await this.rateLimit.consume([
      { key: `email:${userId}`, max: 1, windowSec: 60 },
      { key: `email-h:${userId}`, max: 5, windowSec: 3600 },
    ]);
    const token = await this.tokens.issue("email_verify", { userId, email });
    await this.notifications.send(
      { email },
      "email_verify",
      { url: this.link("/connexion/email", token) },
      userId,
    );
  }

  async verifyEmail(token: string, client: ClientInfo): Promise<void> {
    const { userId, email } = await this.tokens.consume("email_verify", token);
    const user = await this.prisma.user
      .update({ where: { id: userId }, data: { email }, select: accountSelect })
      .catch((error: unknown) => {
        throw isUniqueViolation(error) ? contactTaken() : error;
      });
    await this.record("auth.email_verified", user, client);
  }

  // ───────────── Interne ─────────────

  private find(loginId: string): Promise<Account | null> {
    return this.prisma.user.findUnique({ where: { loginId }, select: accountSelect });
  }

  private limitLogin(method: string, identifier: string, client: ClientInfo): Promise<void> {
    return this.rateLimit.consume([
      { key: `login-ip:${client.ip}`, max: this.config.LOGIN_MAX_PER_MIN_IP, windowSec: 60 },
      { key: `login:${method}:${identifier}`, max: 10, windowSec: 600 },
    ]);
  }

  private async login(account: Account, client: ClientInfo): Promise<OpenedSession> {
    if (!isActive(account)) {
      throw new AppError(403, "FORBIDDEN", "Compte désactivé, contactez CALI.");
    }
    await this.prisma.user.update({
      where: { id: account.id },
      data: { lastLoginAt: new Date() },
    });
    await this.record("auth.login", account, client);
    return this.open(account, client);
  }

  private async open(account: Account, client: ClientInfo): Promise<OpenedSession> {
    const kind = isStaff(account) ? "STAFF" : "STUDENT";
    const session = await this.sessions.create(account.id, kind, client);
    return { ...session, identifier: account.loginId };
  }

  /** Jeton dans le fragment (#) : jamais envoyé aux serveurs ni écrit dans leurs journaux. */
  private link(path: string, token: string): string {
    return `${this.config.PUBLIC_WEB_URL.replace(/\/$/, "")}${path}#token=${token}`;
  }

  private record(action: string, account: Account, client: ClientInfo): Promise<void> {
    return this.audit.record({
      actorType: isStaff(account) ? "STAFF" : "STUDENT",
      actorId: account.id,
      action,
      entity: "user",
      entityId: account.id,
      ip: client.ip,
      userAgent: client.device?.slice(0, 200),
    });
  }
}

function contactValue(contact: Contact): string {
  return "phone" in contact ? contact.phone : contact.email;
}

function contactOf(account: Account): Contact | null {
  if (account.phone) return { phone: account.phone };
  return account.email ? { email: account.email } : null;
}

function isActive(account: Account): boolean {
  return account.status === "ACTIVE" && !account.deletedAt;
}

function isStaff(account: Account): boolean {
  return account.roles.some((r) => isStaffRole(r.role));
}

function passwordState(account: Account): string {
  return createHash("sha256")
    .update(account.passwordHash ?? "")
    .digest("hex")
    .slice(0, 16);
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

function credentialsInvalid(): AppError {
  return new AppError(401, "CREDENTIALS_INVALID", "Identifiant ou mot de passe incorrect.");
}

function contactTaken(): AppError {
  return new AppError(409, "CONTACT_TAKEN", "Ce contact est déjà utilisé par un autre compte.");
}
