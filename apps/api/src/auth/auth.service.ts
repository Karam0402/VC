import { Inject, Injectable } from "@nestjs/common";
import { createHash, randomBytes, randomInt } from "node:crypto";
import type { Prisma, User } from "@erp/database";
import type {
  ChangePasswordInput,
  EmailLoginInput,
  GoogleLoginInput,
  RegisterInput,
  ResetPasswordInput,
  VerifyOtpInput,
} from "@erp/validation";
import { ENV, type Env } from "../config/env";
import { AuditService } from "../common/audit.service";
import { AppException } from "../common/errors";
import { PrismaService } from "../common/prisma.service";
import { OtpService } from "./otp.service";
import { PasswordService } from "./password.service";
import { GOOGLE_VERIFIER, type GoogleVerifier } from "./providers/google-verifier";
import { MAIL_PROVIDER, type MailProvider } from "./providers/mail.provider";
import { type ClientInfo, type IssuedTokens, TokenService } from "./token.service";

const REFERRAL_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I

export interface AuthResult {
  tokens: IssuedTokens;
  user: PublicUser;
  isNewUser: boolean;
}

export type PublicUser = Pick<User, "id" | "type" | "fullName" | "email" | "phone" | "avatarUrl" | "referralCode" | "promoOptIn"> & {
  phoneVerified: boolean;
  emailVerified: boolean;
  hasPassword: boolean;
};

export function toPublicUser(u: User): PublicUser {
  return {
    id: u.id,
    type: u.type,
    fullName: u.fullName,
    email: u.email,
    phone: u.phone,
    avatarUrl: u.avatarUrl,
    referralCode: u.referralCode,
    phoneVerified: u.phoneVerifiedAt !== null,
    emailVerified: u.emailVerifiedAt !== null,
    hasPassword: u.passwordHash !== null,
    promoOptIn: u.promoOptIn,
  };
}

@Injectable()
export class AuthService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(GOOGLE_VERIFIER) private readonly google: GoogleVerifier,
    @Inject(MAIL_PROVIDER) private readonly mail: MailProvider,
    private readonly prisma: PrismaService,
    private readonly otp: OtpService,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    private readonly audit: AuditService,
  ) {}

  // ---------------------------------------------------------------- OTP login

  async verifyOtpLogin(input: VerifyOtpInput, client: ClientInfo): Promise<AuthResult> {
    // Validate the referral code first so a typo does not burn the OTP.
    const referredById = await this.resolveReferrer(input.referralCode);
    await this.otp.verify(input.phone, "LOGIN", input.code);
    let user = await this.prisma.user.findUnique({ where: { phone: input.phone } });
    let isNewUser = false;
    if (!user) {
      user = await this.createCustomer({
        phone: input.phone,
        phoneVerifiedAt: new Date(),
        fullName: input.fullName ?? null,
        referredById,
        authIdentities: { create: { provider: "PHONE_OTP", providerUserId: input.phone } },
      });
      isNewUser = true;
    } else if (!user.phoneVerifiedAt) {
      user = await this.prisma.user.update({ where: { id: user.id }, data: { phoneVerifiedAt: new Date() } });
    }
    return this.completeLogin(user, client, isNewUser);
  }

  // ---------------------------------------------------------- email/password

  async register(input: RegisterInput, client: ClientInfo): Promise<AuthResult> {
    const existing = await this.prisma.user.findFirst({
      where: { OR: [{ email: input.email }, { phone: input.phone }] },
      select: { email: true },
    });
    if (existing) {
      throw AppException.conflict(
        "ACCOUNT_EXISTS",
        existing.email?.toLowerCase() === input.email
          ? "An account with this email already exists. Sign in instead."
          : "An account with this mobile number already exists. Sign in with OTP instead.",
      );
    }
    const user = await this.createCustomer({
      fullName: input.fullName,
      email: input.email,
      phone: input.phone, // verified later by OTP (required before first checkout)
      passwordHash: await this.passwords.hash(input.password),
      referredById: await this.resolveReferrer(input.referralCode),
    });
    return this.completeLogin(user, client, true);
  }

  async loginWithPassword(input: EmailLoginInput, client: ClientInfo): Promise<AuthResult> {
    const user = await this.prisma.user.findUnique({ where: { email: input.email } });
    const ok = await this.passwords.verify(user?.passwordHash, input.password);
    if (!user || !ok || user.deletedAt) {
      throw AppException.unauthenticated("Incorrect email or password", "INVALID_CREDENTIALS");
    }
    return this.completeLogin(user, client, false);
  }

  // ----------------------------------------------------------------- Google

  async loginWithGoogle(input: GoogleLoginInput, client: ClientInfo): Promise<AuthResult> {
    const profile = await this.google.verify(input.idToken);
    if (!profile) throw AppException.unauthenticated("Google sign-in failed. Please try again.", "GOOGLE_TOKEN_INVALID");

    const identity = await this.prisma.authIdentity.findUnique({
      where: { provider_providerUserId: { provider: "GOOGLE", providerUserId: profile.sub } },
      include: { user: true },
    });
    if (identity) return this.completeLogin(identity.user, client, false);

    // Link to an existing account only when Google has verified the email.
    if (profile.email && profile.emailVerified) {
      const byEmail = await this.prisma.user.findUnique({ where: { email: profile.email } });
      if (byEmail) {
        await this.prisma.authIdentity.create({ data: { userId: byEmail.id, provider: "GOOGLE", providerUserId: profile.sub } });
        const user = byEmail.emailVerifiedAt
          ? byEmail
          : await this.prisma.user.update({ where: { id: byEmail.id }, data: { emailVerifiedAt: new Date() } });
        return this.completeLogin(user, client, false);
      }
    }

    const user = await this.createCustomer({
      fullName: profile.name,
      email: profile.emailVerified ? profile.email : null,
      emailVerifiedAt: profile.emailVerified ? new Date() : null,
      avatarUrl: profile.picture,
      referredById: await this.resolveReferrer(input.referralCode),
      authIdentities: { create: { provider: "GOOGLE", providerUserId: profile.sub } },
    });
    return this.completeLogin(user, client, true);
  }

  // ---------------------------------------------------------- password reset

  /** Always succeeds from the caller's view, so it cannot be used to find accounts. */
  async forgotPassword(email: string): Promise<void> {
    if (this.env.MAIL_PROVIDER === "disabled") {
      throw new AppException("EMAIL_DISABLED", "Password reset by email isn't available yet. Please contact the store.", 503);
    }
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || user.deletedAt || user.status !== "ACTIVE") return;
    const token = randomBytes(32).toString("base64url");
    await this.prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash: createHash("sha256").update(token).digest("hex"),
        expiresAt: new Date(Date.now() + this.env.PASSWORD_RESET_TTL_MINUTES * 60_000),
      },
    });
    await this.mail.send({
      to: email,
      subject: "Reset your password",
      text: `Use this link within ${this.env.PASSWORD_RESET_TTL_MINUTES} minutes to set a new password: ${this.env.PASSWORD_RESET_URL}?token=${token}\n\nIf you did not ask for this, ignore this email.`,
    });
  }

  async resetPassword(input: ResetPasswordInput, ipAddress: string | null): Promise<void> {
    let userId: string;
    if ("token" in input) {
      const tokenHash = createHash("sha256").update(input.token).digest("hex");
      const record = await this.prisma.passwordResetToken.findUnique({ where: { tokenHash } });
      if (!record || record.usedAt || record.expiresAt < new Date()) {
        throw new AppException("RESET_TOKEN_INVALID", "This reset link is invalid or has expired");
      }
      const used = await this.prisma.passwordResetToken.updateMany({
        where: { id: record.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      if (used.count !== 1) throw new AppException("RESET_TOKEN_INVALID", "This reset link was already used");
      userId = record.userId;
    } else {
      await this.otp.verify(input.phone, "RESET_PASSWORD", input.code);
      const user = await this.prisma.user.findUnique({ where: { phone: input.phone } });
      if (!user) throw new AppException("OTP_INVALID", "Incorrect or expired code");
      userId = user.id;
    }
    await this.prisma.user.update({ where: { id: userId }, data: { passwordHash: await this.passwords.hash(input.newPassword) } });
    await this.tokens.revokeAll(userId); // sign out every device
    await this.audit.log({ actorId: userId, action: "auth.password_reset", entityType: "user", entityId: userId, ipAddress });
  }

  async changePassword(userId: string, sessionId: string, input: ChangePasswordInput): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.passwordHash) {
      const ok = await this.passwords.verify(user.passwordHash, input.currentPassword ?? "");
      if (!ok) throw new AppException("INVALID_CREDENTIALS", "Current password is incorrect");
    }
    await this.prisma.user.update({ where: { id: userId }, data: { passwordHash: await this.passwords.hash(input.newPassword) } });
    await this.tokens.revokeOthers(userId, sessionId); // keep this device signed in
    await this.audit.log({ actorId: userId, action: "auth.password_change", entityType: "user", entityId: userId });
  }

  async verifyPhone(userId: string, phone: string, code: string): Promise<PublicUser> {
    await this.otp.verify(phone, "VERIFY_PHONE", code);
    const owner = await this.prisma.user.findUnique({ where: { phone }, select: { id: true } });
    if (owner && owner.id !== userId) throw AppException.conflict("PHONE_IN_USE", "This number belongs to another account");
    const user = await this.prisma.user.update({ where: { id: userId }, data: { phone, phoneVerifiedAt: new Date() } });
    return toPublicUser(user);
  }

  async phoneRegistered(phone: string): Promise<boolean> {
    return (await this.prisma.user.count({ where: { phone, deletedAt: null } })) > 0;
  }

  async me(userId: string): Promise<PublicUser> {
    return toPublicUser(await this.prisma.user.findUniqueOrThrow({ where: { id: userId } }));
  }

  // ---------------------------------------------------------------- helpers

  private async completeLogin(user: User, client: ClientInfo, isNewUser: boolean): Promise<AuthResult> {
    if (user.deletedAt || user.status !== "ACTIVE") {
      throw AppException.forbidden("This account is not active. Please contact the store.", "ACCOUNT_INACTIVE");
    }
    const tokens = await this.tokens.issue({ id: user.id, type: user.type as "CUSTOMER" | "STAFF" | "ADMIN" }, client);
    await this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    return { tokens, user: toPublicUser(user), isNewUser };
  }

  private async createCustomer(data: Omit<Prisma.UserUncheckedCreateInput, "referralCode" | "type">): Promise<User> {
    const customerRole = await this.prisma.role.findUnique({ where: { code: "CUSTOMER" }, select: { id: true } });
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        return await this.prisma.user.create({
          data: {
            ...data,
            type: "CUSTOMER",
            referralCode: generateReferralCode(),
            ...(customerRole ? { userRoles: { create: { roleId: customerRole.id } } } : {}),
          },
        });
      } catch (err) {
        const target = (err as { code?: string; meta?: { target?: unknown } }).code === "P2002" ? JSON.stringify((err as { meta?: unknown }).meta ?? "") : "";
        if (target.includes("referral_code")) continue; // astronomically rare collision: retry
        throw err;
      }
    }
    throw new Error("Could not allocate a referral code");
  }

  private async resolveReferrer(code?: string): Promise<string | null> {
    if (!code) return null;
    const referrer = await this.prisma.user.findUnique({ where: { referralCode: code }, select: { id: true } });
    if (!referrer) throw AppException.validation([{ path: "referralCode", message: "Referral code not found" }]);
    return referrer.id;
  }
}

function generateReferralCode(): string {
  let code = "";
  for (let i = 0; i < 8; i++) code += REFERRAL_ALPHABET[randomInt(REFERRAL_ALPHABET.length)];
  return code;
}
