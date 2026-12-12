import { Body, Controller, HttpCode, Inject, Post, Req, Res } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import {
  type OtpRequest,
  otpRequestSchema,
  type OtpVerify,
  otpVerifySchema,
  type TokenResponse,
} from "@cali/contracts";
import type { CookieOptions, Request, Response } from "express";
import { ZodPipe } from "../common/zod.pipe.js";
import { APP_CONFIG, type AppConfig } from "../config/config.module.js";
import { AuthService, type ClientInfo } from "./auth.service.js";
import { Public } from "./decorators.js";
import { type IssuedTokens, REFRESH_TOKEN_TTL_SEC } from "./token.service.js";

export const REFRESH_COOKIE = "cali_rt";

@ApiTags("auth")
@Public()
@Controller("auth")
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Post("otp/request")
  @HttpCode(204)
  async requestOtp(
    @Body(new ZodPipe(otpRequestSchema)) body: OtpRequest,
    @Req() req: Request,
  ): Promise<void> {
    await this.auth.requestOtp(body.phone, client(req));
  }

  @Post("otp/verify")
  @HttpCode(200)
  async verifyOtp(
    @Body(new ZodPipe(otpVerifySchema)) body: OtpVerify,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<TokenResponse> {
    return this.respond(res, await this.auth.verifyOtp(body.phone, body.code, client(req)));
  }

  @Post("refresh")
  @HttpCode(200)
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<TokenResponse> {
    try {
      return this.respond(res, await this.auth.refresh(readRefresh(req), client(req)));
    } catch (error) {
      res.clearCookie(REFRESH_COOKIE, this.cookieOptions());
      throw error;
    }
  }

  @Post("logout")
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.auth.logout(readRefresh(req), client(req));
    res.clearCookie(REFRESH_COOKIE, this.cookieOptions());
  }

  private respond(res: Response, tokens: IssuedTokens): TokenResponse {
    res.cookie(REFRESH_COOKIE, tokens.refreshToken, {
      ...this.cookieOptions(),
      maxAge: REFRESH_TOKEN_TTL_SEC * 1000,
    });
    return { accessToken: tokens.accessToken, expiresIn: tokens.expiresIn };
  }

  /** Cookie httpOnly, Secure (hors dev), SameSite=Strict, limité aux routes d'auth. */
  private cookieOptions(): CookieOptions {
    return {
      httpOnly: true,
      secure: this.config.NODE_ENV === "production",
      sameSite: "strict",
      path: "/api/v1/auth",
    };
  }
}

function readRefresh(req: Request): string | undefined {
  const cookies = req.cookies as Record<string, unknown> | undefined;
  const value = cookies?.[REFRESH_COOKIE];
  return typeof value === "string" && value.length > 0 && value.length < 200 ? value : undefined;
}

function client(req: Request): ClientInfo {
  return { ip: req.ip ?? "unknown", device: req.get("user-agent") };
}
