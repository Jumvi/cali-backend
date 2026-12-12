import type { ErrorCode } from "@cali/contracts";

/** Erreur métier : traduite en application/problem+json (RFC 9457) par ProblemFilter. */
export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    message: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "AppError";
  }
}
