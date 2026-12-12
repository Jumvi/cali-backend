import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { NotificationsModule } from "../notifications/notifications.module.js";
import { AuthController } from "./auth.controller.js";
import { AuthGuard } from "./auth.guard.js";
import { AuthService } from "./auth.service.js";
import { OneTimeTokenService } from "./one-time-token.service.js";
import { OtpService } from "./otp.service.js";
import { OwnershipService } from "./ownership.service.js";
import { PasswordService } from "./password.service.js";
import { SessionService } from "./session.service.js";
import { TotpService } from "./totp.service.js";

@Module({
  imports: [NotificationsModule],
  controllers: [AuthController],
  providers: [
    AuthService,
    OneTimeTokenService,
    OtpService,
    OwnershipService,
    PasswordService,
    SessionService,
    TotpService,
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
  exports: [AuthService, OwnershipService, SessionService],
})
export class AuthModule {}
