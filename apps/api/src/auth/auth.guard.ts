import { type CanActivate, type ExecutionContext, Inject, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { type Action, scopeFor } from "@cali/contracts";
import type { Request, Response } from "express";
import { AppError } from "../common/app-error.js";
import { APP_CONFIG, type AppConfig } from "../config/config.module.js";
import type { AuthRequest } from "./auth.types.js";
import { IS_PUBLIC, REQUIRED_ACTION } from "./decorators.js";
import { readSessionCookie, setSessionCookie } from "./session-cookie.js";
import { SessionService } from "./session.service.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Garde GLOBALE : toute route exige une session valide (cookie), sauf @Public().
 * La matrice §9 est appliquée si la route déclare @Can(action) ; la propriété des données
 * est vérifiée par OwnershipService dans les services.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const req = http.getRequest<AuthRequest>();
    this.checkOrigin(req);

    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const token = readSessionCookie(req, this.config);
    const session = token ? await this.sessions.resolve(token) : null;
    if (!token || !session) {
      throw new AppError(401, "UNAUTHENTICATED", "Authentification requise.");
    }
    if (session.renewedUntil) {
      setSessionCookie(http.getResponse<Response>(), this.config, token, session.renewedUntil);
    }
    req.user = { id: session.userId, sessionId: session.sessionId, roles: session.roles };

    const action = this.reflector.getAllAndOverride<Action | undefined>(REQUIRED_ACTION, targets);
    if (!action) return true;

    const scope = scopeFor(
      action,
      req.user.roles.map((r) => r.role),
    );
    if (!scope) throw new AppError(403, "FORBIDDEN", "Action non autorisée.");

    // Portée campus : union des campus des rôles qui accordent l'action (null = tous).
    const granting = req.user.roles.filter((r) => scopeFor(action, [r.role]) !== null);
    const campusIds = granting.some((r) => r.campusId === null)
      ? null
      : [...new Set(granting.map((r) => r.campusId).filter((c): c is string => c !== null))];
    req.permission = { action, scope, campusIds };
    return true;
  }

  /**
   * CSRF, en plus de SameSite=Lax : un navigateur envoie toujours Origin sur une requête
   * qui modifie des données. Absent = appel de serveur à serveur (front, webhook).
   */
  private checkOrigin(req: Request): void {
    const origin = req.get("origin");
    if (SAFE_METHODS.has(req.method) || origin === undefined) return;
    const sameHost = URL.canParse(origin) && new URL(origin).host === req.get("host");
    if (!sameHost && !this.config.CORS_ORIGINS.includes(origin)) {
      throw new AppError(403, "FORBIDDEN", "Origine non autorisée.");
    }
  }
}
