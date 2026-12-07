import { Injectable, Logger } from "@nestjs/common";

export const MAIL_PROVIDER = Symbol("MAIL_PROVIDER");

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

export interface MailProvider {
  send(message: MailMessage): Promise<void>;
}

/** Development / test provider. SMTP/SES provider is added with the notifications module (Phase 9). */
@Injectable()
export class ConsoleMailProvider implements MailProvider {
  private readonly logger = new Logger("Mail");
  readonly sent: MailMessage[] = [];

  async send(message: MailMessage): Promise<void> {
    this.sent.push(message);
    this.logger.log(`Mail to ${message.to}: ${message.subject}`);
  }
}
