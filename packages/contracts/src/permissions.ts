import type { Role } from "./roles.js";

/**
 * Matrice des permissions (dossier §9) : SOURCE UNIQUE, utilisée par les gardes de
 * l'API et par l'affichage des menus. Le rôle donne l'action, la portée donne le
 * périmètre. Une case absente = refus. Chaque refus est vérifié par un test généré.
 */
export type Scope =
  | "own" // ses propres données (étudiant / parent)
  | "forStudent" // au nom d'un étudiant (guichet)
  | "campus" // son ou ses campus (role_assignment.campus_id)
  | "all"
  | "employees" // les employés de son entreprise
  | "classes" // ses classes (enseignant)
  | "read" // lecture seule
  | "request" // peut demander, pas valider
  | "approve"
  | "prices" // limité aux prix
  | "financial"; // rapports financiers

export const actions = [
  "offer.enroll", // voir l'offre, s'inscrire, payer
  "orders.read",
  "enrollments.assign",
  "payments.manual",
  "refunds.manage",
  "catalog.manage", // offre et prix
  "placement.result",
  "teaching.attendance", // appel et fiches
  "sponsors.approve",
  "reports.read",
  "users.manage", // comptes et rôles
  "audit.read",
] as const;
export type Action = (typeof actions)[number];

type Matrix = Record<Action, Partial<Record<Role, Scope>>>;

export const permissions: Matrix = {
  "offer.enroll": { STUDENT: "own", ENROLLMENT: "forStudent" },
  "orders.read": {
    STUDENT: "own",
    ENROLLMENT: "campus",
    FINANCE: "all",
    COMPANY: "employees",
    MANAGEMENT: "all",
    ADMIN: "all",
  },
  "enrollments.assign": { ENROLLMENT: "campus", ADMIN: "all" },
  "payments.manual": { ENROLLMENT: "campus", FINANCE: "all" },
  "refunds.manage": { ENROLLMENT: "request", FINANCE: "approve" },
  "catalog.manage": { FINANCE: "prices", ADMIN: "all" },
  "placement.result": { EVALUATOR: "all" },
  "teaching.attendance": { TEACHER: "classes", ENROLLMENT: "read", MANAGEMENT: "read" },
  "sponsors.approve": { COMPANY: "approve" },
  "reports.read": {
    TEACHER: "classes",
    ENROLLMENT: "campus",
    FINANCE: "financial",
    COMPANY: "employees",
    MANAGEMENT: "all",
    ADMIN: "all",
  },
  "users.manage": { ADMIN: "all" },
  "audit.read": { MANAGEMENT: "read", ADMIN: "read" },
};

/** Portée accordée par le premier rôle qui autorise l'action, sinon `null` (refus). */
export function scopeFor(action: Action, userRoles: readonly Role[]): Scope | null {
  for (const role of userRoles) {
    const scope = permissions[action][role];
    if (scope) return scope;
  }
  return null;
}

export function can(action: Action, userRoles: readonly Role[]): boolean {
  return scopeFor(action, userRoles) !== null;
}
