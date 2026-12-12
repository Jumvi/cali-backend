import { createParamDecorator, type ExecutionContext, SetMetadata } from "@nestjs/common";
import type { Action } from "@cali/contracts";
import type { AuthRequest, AuthUser, Permission } from "./auth.types.js";
import type { ClientInfo } from "./session.service.js";

export const IS_PUBLIC = "cali:isPublic";
export const REQUIRED_ACTION = "cali:requiredAction";

/** Route accessible sans authentification (offre, contenu, webhook, santé). Explicite. */
export const Public = (): MethodDecorator & ClassDecorator => SetMetadata(IS_PUBLIC, true);

/** Action de la matrice §9 requise pour cette route (vérifiée côté API, jamais côté navigateur). */
export const Can = (action: Action): MethodDecorator & ClassDecorator =>
  SetMetadata(REQUIRED_ACTION, action);

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => {
  const user = ctx.switchToHttp().getRequest<AuthRequest>().user;
  if (!user) throw new Error("CurrentUser utilisé sur une route publique");
  return user;
});

export const CurrentPermission = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): Permission => {
    const permission = ctx.switchToHttp().getRequest<AuthRequest>().permission;
    if (!permission) throw new Error("CurrentPermission utilisé sans @Can()");
    return permission;
  },
);

/** Adresse et navigateur de l'appelant (limitation de débit, journal d'audit). */
export const Client = createParamDecorator((_: unknown, ctx: ExecutionContext): ClientInfo => {
  const req = ctx.switchToHttp().getRequest<AuthRequest>();
  return { ip: req.ip ?? "unknown", device: req.get("user-agent") };
});
