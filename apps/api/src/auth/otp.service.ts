import { Inject, Injectable } from "@nestjs/common";
import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import type { OtpPurpose } from "@erp/database";
import { ENV, type Env } from "../config/env";
import { AppException } from "../common/errors";
import { PrismaService } from "../common/prisma.service";
import { RedisService } from "../common/redis";
import { SMS_PROVIDER, type SmsProvider } from "./providers/sms.provider";

const SEND_LIMIT_PER_TARGET = { count: 3, windowSeconds: 15 * 60 };
const SEND_LIMIT_PER_IP = { count: 10, windowSeconds: 60 * 60 };
const RESEND_COOLDOWN_SECONDS = 30;

/** Six-digit one-time codes: hashed at rest, single use, expiring, attempt- and rate-limited. */
@Injectable()
export class OtpService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(SMS_PROVIDER) private readonly sms: SmsProvider,
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  private hashCode(target: string, purpose: string, code: string): string {
    return createHmac("sha256", this.env.OTP_HASH_SECRET).update(`${target}:${purpose}:${code}`).digest("hex");
  }

  async send(target: string, purpose: OtpPurpose, ipAddress: string | null): Promise<{ expiresIn: number; resendIn: number }> {
    // SMS_PROVIDER=disabled: a live site without an SMS provider yet (no OTPs are created or logged).
    if (this.env.SMS_PROVIDER === "disabled") {
      throw new AppException("SMS_DISABLED", "Sign-in with a mobile number isn't available yet. Please use email or Google.", 503);
    }
    if (this.env.RATE_LIMIT_ENABLED) {
      if ((await this.redis.exists(`otp:cooldown:${target}`)) === 1) {
        throw AppException.tooManyRequests("Please wait before requesting another code", RESEND_COOLDOWN_SECONDS);
      }
      const perTarget = await this.redis.hit(`otp:target:${target}`, SEND_LIMIT_PER_TARGET.windowSeconds);
      if (perTarget > SEND_LIMIT_PER_TARGET.count) {
        throw AppException.tooManyRequests("Too many codes requested for this number. Try again in 15 minutes.", 900);
      }
      if (ipAddress) {
        const perIp = await this.redis.hit(`otp:ip:${ipAddress}`, SEND_LIMIT_PER_IP.windowSeconds);
        if (perIp > SEND_LIMIT_PER_IP.count) throw AppException.tooManyRequests(undefined, 3600);
      }
    }

    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    await this.prisma.$transaction([
      // Only the newest code is valid.
      this.prisma.otpCode.updateMany({ where: { target, purpose, consumedAt: null }, data: { consumedAt: new Date() } }),
      this.prisma.otpCode.create({
        data: {
          target,
          purpose,
          codeHash: this.hashCode(target, purpose, code),
          expiresAt: new Date(Date.now() + this.env.OTP_TTL_SECONDS * 1000),
          ipAddress,
        },
      }),
    ]);
    await this.redis.set(`otp:cooldown:${target}`, "1", "EX", RESEND_COOLDOWN_SECONDS);
    try {
      await this.sms.sendOtp(target, code, purpose);
    } catch {
      // Let the customer try again straight away instead of waiting out the cooldown.
      await this.redis.del(`otp:cooldown:${target}`);
      throw new AppException("SMS_FAILED", "We couldn't send the code just now. Please try again in a minute.", 503);
    }
    return { expiresIn: this.env.OTP_TTL_SECONDS, resendIn: RESEND_COOLDOWN_SECONDS };
  }

  /** Throws OTP_INVALID / OTP_EXPIRED / OTP_TOO_MANY_ATTEMPTS; consumes the code on success. */
  async verify(target: string, purpose: OtpPurpose, code: string): Promise<void> {
    const otp = await this.prisma.otpCode.findFirst({
      where: { target, purpose, consumedAt: null },
      orderBy: { createdAt: "desc" },
    });
    if (!otp) throw new AppException("OTP_INVALID", "Incorrect or expired code. Request a new one.");
    if (otp.expiresAt < new Date()) throw new AppException("OTP_EXPIRED", "This code has expired. Request a new one.");
    if (otp.attempts >= this.env.OTP_MAX_ATTEMPTS) {
      throw new AppException("OTP_TOO_MANY_ATTEMPTS", "Too many wrong attempts. Request a new code.");
    }
    const expected = Buffer.from(otp.codeHash);
    const actual = Buffer.from(this.hashCode(target, purpose, code));
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
      await this.prisma.otpCode.update({ where: { id: otp.id }, data: { attempts: { increment: 1 } } });
      throw new AppException("OTP_INVALID", "Incorrect code");
    }
    const consumed = await this.prisma.otpCode.updateMany({
      where: { id: otp.id, consumedAt: null },
      data: { consumedAt: new Date() },
    });
    if (consumed.count !== 1) throw new AppException("OTP_INVALID", "This code was already used");
  }
}
