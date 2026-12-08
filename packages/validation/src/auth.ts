import { z } from "zod";
import { email, indianMobile, otpCode, password } from "./common";

const referralCode = z.string().trim().toUpperCase().regex(/^[A-Z0-9]{4,12}$/, "Invalid referral code");

export const requestOtpSchema = z.object({
  phone: indianMobile,
  purpose: z.enum(["LOGIN", "VERIFY_PHONE", "RESET_PASSWORD"]).default("LOGIN"),
});

export const verifyOtpSchema = z.object({
  phone: indianMobile,
  code: otpCode,
  fullName: z.string().trim().min(2).max(80).optional(),
  referralCode: referralCode.optional(),
});

export const emailLoginSchema = z.object({
  email,
  password: z.string().min(1).max(128),
});

export const registerSchema = z.object({
  fullName: z.string().trim().min(2).max(80),
  email,
  phone: indianMobile,
  password,
  referralCode: referralCode.optional(),
});

export const googleLoginSchema = z.object({
  idToken: z.string().min(20).max(4096),
  referralCode: referralCode.optional(),
});

export const refreshSchema = z.object({
  /** Mobile apps send the token in the body; web uses the httpOnly cookie. */
  refreshToken: z.string().min(40).max(200).optional(),
});

export const forgotPasswordSchema = z.object({ email });

export const resetPasswordSchema = z.union([
  z.object({ token: z.string().min(20).max(200), newPassword: password }),
  z.object({ phone: indianMobile, code: otpCode, newPassword: password }),
]);

export const changePasswordSchema = z.object({
  currentPassword: z.string().max(128).optional(), // optional for accounts created by OTP / Google
  newPassword: password,
});

export const verifyPhoneSchema = z.object({ phone: indianMobile, code: otpCode });

export type RequestOtpInput = z.infer<typeof requestOtpSchema>;
export type VerifyOtpInput = z.infer<typeof verifyOtpSchema>;
export type EmailLoginInput = z.infer<typeof emailLoginSchema>;
export type RegisterInput = z.infer<typeof registerSchema>;
export type GoogleLoginInput = z.infer<typeof googleLoginSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
