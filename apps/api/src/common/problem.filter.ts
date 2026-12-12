import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from "@nestjs/common";
import type { ErrorCode } from "@cali/contracts";
import type { Request, Response } from "express";
import { AppError } from "./app-error.js";

const codeByStatus: Partial<Record<number, ErrorCode>> = {
  400: "VALIDATION_FAILED",
  401: "UNAUTHENTICATED",
  403: "FORBIDDEN",
  404: "NOT_FOUND",
  429: "RATE_LIMITED",
};

/**
 * Toutes les erreurs au format RFC 9457 (application/problem+json) avec un `code`
 * métier stable. Une erreur inattendue ne divulgue jamais de détail interne.
 */
@Catch()
export class ProblemFilter implements ExceptionFilter {
  private readonly logger = new Logger(ProblemFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<Request>();
    const res = ctx.getResponse<Response>();

    let status: number = HttpStatus.INTERNAL_SERVER_ERROR;
    let code: ErrorCode = "INTERNAL";
    let detail = "Erreur interne.";
    let extra: Record<string, unknown> = {};

    if (exception instanceof AppError) {
      ({ status, code, extra } = exception);
      detail = exception.message;
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      code = codeByStatus[status] ?? (status >= 500 ? "INTERNAL" : "VALIDATION_FAILED");
      detail = status >= 500 ? "Erreur interne." : exception.message;
    } else {
      this.logger.error(exception);
    }

    res
      .status(status)
      .type("application/problem+json")
      .json({
        type: `urn:caliEnglish:error:${code.toLowerCase()}`,
        title: code,
        status,
        code,
        detail,
        instance: req.originalUrl,
        ...extra,
      });
  }
}
