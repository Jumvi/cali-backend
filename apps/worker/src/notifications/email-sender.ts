import { createTransport, type Transporter } from "nodemailer";
import type { Message } from "./templates.js";

/** Envoi d'e-mails par SMTP (Mailpit en local). */
export class EmailSender {
  private readonly mailer: Transporter;

  constructor(
    smtpUrl: string,
    private readonly from: string,
  ) {
    this.mailer = createTransport(smtpUrl);
  }

  async send(to: string, message: Message): Promise<void> {
    await this.mailer.sendMail({ from: this.from, to, ...message });
  }
}
