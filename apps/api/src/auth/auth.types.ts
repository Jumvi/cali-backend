import type { Action, Role, Scope } from "@cali/contracts";
import type { Request } from "express";

export interface RoleGrant {
  role: Role;
  /** `null` = tous les campus. */
  campusId: string | null;
}

export interface AuthUser {
  id: string;
  sessionId: string;
  roles: RoleGrant[];
}

/** Résultat de la garde de permissions, à utiliser pour filtrer les données. */
export interface Permission {
  action: Action;
  scope: Scope;
  /** Campus autorisés pour une portée « campus » (`null` = tous). */
  campusIds: string[] | null;
}

export interface AuthRequest extends Request {
  user?: AuthUser;
  permission?: Permission;
}
