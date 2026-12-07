import { z } from "zod";
import { email, indianMobile, otpCode, password } from "./common";

export const requestOtpSchema = z.object({
  phone: indianMobile,
  purpose: z.enum(["LOGIN", "REGISTER", "VERIFY_PHONE"]).default("LOGIN"),
});

export const verifyOtpSchema = z.object({
  phone: indianMobile,
  code: otpCode,
  fullName: z.string().trim().min(2).max(80).optional(),
  referralCode: z.string().trim().toUpperCase().max(12).optional(),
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
  referralCode: z.string().trim().toUpperCase().max(12).optional(),
});

export const googleLoginSchema = z.object({
  idToken: z.string().min(20),
});

export const resetPasswordSchema = z.object({
  token: z.string().min(20),
  newPassword: password,
});
