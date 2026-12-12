import { type CanActivate, type ExecutionContext, Inject, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { JwtService } from "@nestjs/jwt";
import { type Action, scopeFor } from "@cali/contracts";
import type { PrismaClient } from "@cali/db";
import { AppError } from "../common/app-error.js";
import { PRISMA } from "../prisma/prisma.module.js";
import type { AuthRequest } from "./auth.types.js";
import { IS_PUBLIC, REQUIRED_ACTION } from "./decorators.js";
import { ACCESS_TOKEN_AUDIENCE, ACCESS_TOKEN_ISSUER } from "./token.service.js";

/**
 * Garde GLOBALE : toute route exige un jeton d'accès valide, sauf @Public().
 * Les rôles sont relus en base à chaque requête (révocation immédiate), puis la
 * matrice §9 est appliquée si la route déclare @Can(action).
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    @Inject(PRISMA) private readonly prisma: PrismaClient,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const req = context.switchToHttp().getRequest<AuthRequest>();
    const [scheme, token] = (req.headers.authorization ?? "").split(" ");
    if (scheme !== "Bearer" || !token) throw unauthenticated();

    let sub: string;
    try {
      const payload = await this.jwt.verifyAsync<{ sub: string }>(token, {
        algorithms: ["HS256"],
        issuer: ACCESS_TOKEN_ISSUER,
        audience: ACCESS_TOKEN_AUDIENCE,
      });
      sub = payload.sub;
    } catch {
      throw unauthenticated();
    }

    const user = await this.prisma.user.findFirst({
      where: { id: sub, status: "ACTIVE", deletedAt: null },
      select: { id: true, roles: { select: { role: true, campusId: true } } },
    });
    if (!user) throw unauthenticated();
    req.user = {
      id: user.id,
      roles: user.roles.map((r) => ({ role: r.role, campusId: r.campusId })),
    };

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
}

function unauthenticated(): AppError {
  return new AppError(401, "UNAUTHENTICATED", "Authentification requise.");
}
