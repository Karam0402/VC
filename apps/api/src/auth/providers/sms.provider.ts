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

/**
 * MSG91 (India, DLT-registered) through its Flow API: one approved SMS template with the OTP as
 * a variable. Set MSG91_AUTH_KEY, MSG91_TEMPLATE_ID (the flow/template id from the MSG91 panel)
 * and, if the template's variable isn't called "otp", MSG91_OTP_VAR.
 */
export class Msg91SmsProvider implements SmsProvider {
  private readonly logger = new Logger("SMS");
  constructor(
    private readonly cfg: { authKey: string; templateId: string; otpVar: string; sender?: string },
    private readonly http: typeof fetch = fetch,
  ) {}

  async sendOtp(phone: string, code: string, purpose: string): Promise<void> {
    const mobiles = phone.replace(/^\+/, ""); // MSG91 wants 91XXXXXXXXXX
    const res = await this.http("https://control.msg91.com/api/v5/flow", {
      method: "POST",
      headers: { authkey: this.cfg.authKey, "Content-Type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        template_id: this.cfg.templateId,
        ...(this.cfg.sender ? { sender: this.cfg.sender } : {}),
        short_url: "0",
        recipients: [{ mobiles, [this.cfg.otpVar]: code }],
      }),
      signal: AbortSignal.timeout(10_000),
    });
    const body = (await res.json().catch(() => null)) as { type?: string; message?: string } | null;
    if (!res.ok || body?.type !== "success") {
      // Never log the code. The phone is masked.
      this.logger.error(`MSG91 refused the ${purpose} SMS to ${phone.slice(0, 5)}*****${phone.slice(-2)}: ${res.status} ${body?.message ?? ""}`);
      throw new Error("SMS could not be sent");
    }
  }
}
