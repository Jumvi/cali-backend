import { Injectable, Logger } from "@nestjs/common";
import { createTransport, type Transporter } from "nodemailer";
import type { SmsProvider } from "./sms-provider.js";

/**
 * DÉVELOPPEMENT UNIQUEMENT (refusé en production par la configuration) : le SMS est
 * journalisé et copié dans Mailpit (http://localhost:8025) pour lire les codes OTP.
 */
@Injectable()
export class ConsoleSmsProvider implements SmsProvider {
  readonly name = "console";
  private readonly logger = new Logger(ConsoleSmsProvider.name);
  private readonly mailer: Transporter;

  constructor(
    smtpUrl: string,
    private readonly from: string,
  ) {
    this.mailer = createTransport(smtpUrl);
  }

  async send(to: string, text: string): Promise<void> {
    this.logger.log(`SMS (dev) → ${to} : ${text}`);
    await this.mailer.sendMail({
      from: this.from,
      to: "sms@caliEnglish.local",
      subject: `SMS → ${to}`,
      text,
    });
  }
}
