import { Injectable, Logger } from "@nestjs/common";

export const SMS_PROVIDER = Symbol("SMS_PROVIDER");

export interface SmsProvider {
  /** Send an OTP via a DLT-registered template. Must never log the code in production. */
  sendOtp(phone: string, code: string, purpose: string): Promise<void>;
}

/** Development / test provider: logs the code (masked phone) instead of sending an SMS. */
@Injectable()
export class ConsoleSmsProvider implements SmsProvider {
  private readonly logger = new Logger("SMS");
  readonly sent: Array<{ phone: string; code: string; purpose: string }> = [];

  async sendOtp(phone: string, code: string, purpose: string): Promise<void> {
    this.sent.push({ phone, code, purpose });
    this.logger.log(`OTP for ${phone.slice(0, 5)}*****${phone.slice(-2)} (${purpose}): ${code}`);
  }
}
