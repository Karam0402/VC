import { Inject, Injectable, Logger } from "@nestjs/common";
import nodemailer, { type Transporter } from "nodemailer";
import { ENV, type Env } from "../../config/env";

export const MAIL_PROVIDER = Symbol("MAIL_PROVIDER");

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

export interface MailProvider {
  send(message: MailMessage): Promise<void>;
}

/** Development / test provider: keeps messages in memory and logs the subject. */
@Injectable()
export class ConsoleMailProvider implements MailProvider {
  private readonly logger = new Logger("Mail");
  readonly sent: MailMessage[] = [];

  async send(message: MailMessage): Promise<void> {
    this.sent.push(message);
    this.logger.log(`Mail to ${message.to}: ${message.subject}`);
  }
}

/** MAIL_PROVIDER=disabled: no email service yet. Sending fails (callers record or report it). */
export class DisabledMailProvider implements MailProvider {
  async send(): Promise<void> {
    throw new Error("Email sending is not set up (MAIL_PROVIDER=disabled)");
  }
}

/** Any SMTP service, configured by SMTP_URL. */
@Injectable()
export class SmtpMailProvider implements MailProvider {
  private readonly transport: Transporter;

  constructor(@Inject(ENV) private readonly env: Env) {
    this.transport = nodemailer.createTransport(env.SMTP_URL!);
  }

  async send(message: MailMessage): Promise<void> {
    await this.transport.sendMail({ from: this.env.MAIL_FROM, to: message.to, subject: message.subject, text: message.text });
  }
}
