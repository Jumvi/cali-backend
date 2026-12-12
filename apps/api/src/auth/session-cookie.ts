import type { SessionKind } from "@cali/db";
import type { CookieOptions, Request, Response } from "express";
import type { AppConfig } from "../config/config.module.js";

/** Étudiants, parents, enseignants : 30 jours glissants. Personnel : 12 h fixes. */
export const SESSION_TTL_SEC: Record<SessionKind, number> = {
  STUDENT: 30 * 24 * 3600,
  STAFF: 12 * 3600,
};

/** `__Host-` : le navigateur impose Secure, Path=/ et l'absence de Domain. */
export function sessionCookieName(config: AppConfig): string {
  return config.NODE_ENV === "production" ? "__Host-cali_session" : "cali_session";
}

function options(config: AppConfig): CookieOptions {
  return {
    httpOnly: true,
    secure: config.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
  };
}

export function readSessionCookie(req: Request, config: AppConfig): string | undefined {
  const cookies = req.cookies as Record<string, unknown> | undefined;
  const value = cookies?.[sessionCookieName(config)];
  return typeof value === "string" && value.length > 0 && value.length < 100 ? value : undefined;
}

export function setSessionCookie(
  res: Response,
  config: AppConfig,
  token: string,
  expiresAt: Date,
): void {
  res.cookie(sessionCookieName(config), token, { ...options(config), expires: expiresAt });
}

export function clearSessionCookie(res: Response, config: AppConfig): void {
  res.clearCookie(sessionCookieName(config), options(config));
}
