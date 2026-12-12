import { Controller, HttpCode, Inject, Post, Req, Res } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import {
  type Contact,
  contactSchema,
  type EmailVerify,
  emailVerifySchema,
  type LoginCode,
  loginCodeSchema,
  type LoginCodeVerify,
  loginCodeVerifySchema,
  type LoginPassword,
  loginPasswordSchema,
  type PasswordForgot,
  passwordForgotSchema,
  type PasswordReset,
  passwordResetSchema,
  type SessionResponse,
  sessionResponseSchema,
  type SignupComplete,
  signupCompleteSchema,
  type SignupVerify,
  type SignupVerifyResponse,
  signupVerifyResponseSchema,
  signupVerifySchema,
} from "@cali/contracts";
import type { Request, Response } from "express";
import { Doc, ZodBody } from "../common/openapi.js";
import { APP_CONFIG, type AppConfig } from "../config/config.module.js";
import { AuthService, type OpenedSession } from "./auth.service.js";
import type { AuthUser } from "./auth.types.js";
import { Client, CurrentUser, Public } from "./decorators.js";
import { clearSessionCookie, readSessionCookie, setSessionCookie } from "./session-cookie.js";
import type { ClientInfo } from "./session.service.js";

@ApiTags("auth")
@Controller("auth")
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  // ───────────── Création de compte ─────────────

  @Public()
  @Doc("Inscription 1/3 : envoie un code au téléphone ou à l'e-mail", {
    description: "Le code est envoyé que le contact ait déjà un compte ou non.",
    errors: { 429: ["RATE_LIMITED"] },
  })
  @Post("signup/code")
  @HttpCode(204)
  async signupCode(
    @ZodBody(contactSchema) body: Contact,
    @Client() client: ClientInfo,
  ): Promise<void> {
    await this.auth.requestSignupCode(body, client);
  }

  @Public()
  @Doc("Inscription 2/3 : vérifie le code ; `existing` si le contact a déjà un compte", {
    description:
      "`verified` : poursuivre avec `signupToken` (15 min, une seule utilisation). `existing` : proposer la connexion avec l'identifiant renvoyé.",
    response: signupVerifyResponseSchema,
    errors: { 401: ["OTP_INVALID", "OTP_EXPIRED"], 429: ["RATE_LIMITED"] },
  })
  @Post("signup/verify")
  @HttpCode(200)
  signupVerify(
    @ZodBody(signupVerifySchema) body: SignupVerify,
    @Client() client: ClientInfo,
  ): Promise<SignupVerifyResponse> {
    return this.auth.verifySignupCode(body, client);
  }

  @Public()
  @Doc("Inscription 3/3 : crée le compte, attribue l'identifiant CALI et ouvre la session", {
    description: "Le mot de passe est facultatif : sans lui, la connexion se fait par code.",
    status: 201,
    response: sessionResponseSchema,
    errors: { 401: ["TOKEN_INVALID"], 409: ["CONTACT_TAKEN"] },
  })
  @Post("signup/complete")
  async signupComplete(
    @ZodBody(signupCompleteSchema) body: SignupComplete,
    @Client() client: ClientInfo,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionResponse> {
    return this.respond(res, await this.auth.completeSignup(body, client));
  }

  // ───────────── Connexion ─────────────

  @Public()
  @Doc("Envoie un code de connexion (même réponse si l'identifiant est inconnu)", {
    description:
      "SMS si le compte a un téléphone, sinon e-mail. Rien n'est envoyé au personnel ni à un identifiant inconnu, sans que la réponse le révèle.",
    errors: { 429: ["RATE_LIMITED"] },
  })
  @Post("login/code")
  @HttpCode(204)
  async loginCode(
    @ZodBody(loginCodeSchema) body: LoginCode,
    @Client() client: ClientInfo,
  ): Promise<void> {
    await this.auth.requestLoginCode(body.identifier, client);
  }

  @Public()
  @Doc("Connexion par identifiant CALI et code", {
    description: "403 aussi pour un compte désactivé.",
    response: sessionResponseSchema,
    errors: { 401: ["OTP_INVALID", "OTP_EXPIRED"], 429: ["RATE_LIMITED"] },
  })
  @Post("login/code/verify")
  @HttpCode(200)
  async loginCodeVerify(
    @ZodBody(loginCodeVerifySchema) body: LoginCodeVerify,
    @Client() client: ClientInfo,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionResponse> {
    return this.respond(res, await this.auth.loginWithCode(body, client));
  }

  @Public()
  @Doc("Connexion par identifiant CALI et mot de passe ; TOTP exigé pour le personnel", {
    description:
      "Personnel : renvoyer la requête avec `totp` après `TOTP_REQUIRED`. 403 aussi pour un compte désactivé.",
    response: sessionResponseSchema,
    errors: { 401: ["CREDENTIALS_INVALID", "TOTP_REQUIRED"], 429: ["RATE_LIMITED"] },
  })
  @Post("login/password")
  @HttpCode(200)
  async loginPassword(
    @ZodBody(loginPasswordSchema) body: LoginPassword,
    @Client() client: ClientInfo,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionResponse> {
    return this.respond(res, await this.auth.loginWithPassword(body, client));
  }

  /** Publique et idempotente : efface le cookie même si la session a déjà expiré. */
  @Public()
  @Doc("Ferme la session en cours", {
    description: "Efface aussi le cookie d'une session déjà expirée.",
  })
  @Post("logout")
  @HttpCode(204)
  async logout(
    @Req() req: Request,
    @Client() client: ClientInfo,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.auth.logout(readSessionCookie(req, this.config), client);
    clearSessionCookie(res, this.config);
  }

  @Doc("Ferme toutes les sessions du compte")
  @Post("logout-all")
  @HttpCode(204)
  async logoutAll(
    @CurrentUser() user: AuthUser,
    @Client() client: ClientInfo,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.auth.logoutAll(user.id, client);
    clearSessionCookie(res, this.config);
  }

  // ───────────── Oublis et liens e-mail ─────────────

  @Public()
  @Doc("Renvoie l'identifiant CALI au contact vérifié (même réponse si inconnu)", {
    errors: { 429: ["RATE_LIMITED"] },
  })
  @Post("identifier/recover")
  @HttpCode(204)
  async recoverIdentifier(
    @ZodBody(contactSchema) body: Contact,
    @Client() client: ClientInfo,
  ): Promise<void> {
    await this.auth.recoverIdentifier(body, client);
  }

  @Public()
  @Doc("Mot de passe oublié : code par SMS ou lien par e-mail", {
    description:
      "Personnel : lien par e-mail uniquement. Même réponse si l'identifiant est inconnu.",
    errors: { 429: ["RATE_LIMITED"] },
  })
  @Post("password/forgot")
  @HttpCode(204)
  async forgotPassword(
    @ZodBody(passwordForgotSchema) body: PasswordForgot,
    @Client() client: ClientInfo,
  ): Promise<void> {
    await this.auth.forgotPassword(body, client);
  }

  @Public()
  @Doc("Nouveau mot de passe, par lien ou par code ; ferme toutes les sessions", {
    description:
      "Avec `token` (lien) ou avec `identifier` et `code` (SMS). Un lien périme dès que le mot de passe change.",
    errors: { 401: ["OTP_INVALID", "OTP_EXPIRED", "TOKEN_INVALID"], 429: ["RATE_LIMITED"] },
  })
  @Post("password/reset")
  @HttpCode(204)
  async resetPassword(
    @ZodBody(passwordResetSchema) body: PasswordReset,
    @Client() client: ClientInfo,
  ): Promise<void> {
    await this.auth.resetPassword(body, client);
  }

  @Public()
  @Doc("Confirme une adresse e-mail à partir du lien reçu", {
    errors: { 401: ["TOKEN_INVALID"], 409: ["CONTACT_TAKEN"] },
  })
  @Post("email/verify")
  @HttpCode(204)
  async verifyEmail(
    @ZodBody(emailVerifySchema) body: EmailVerify,
    @Client() client: ClientInfo,
  ): Promise<void> {
    await this.auth.verifyEmail(body.token, client);
  }

  private respond(res: Response, session: OpenedSession): SessionResponse {
    setSessionCookie(res, this.config, session.token, session.expiresAt);
    return { identifier: session.identifier, expiresAt: session.expiresAt.toISOString() };
  }
}
