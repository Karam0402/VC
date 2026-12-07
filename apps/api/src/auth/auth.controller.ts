import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req, Res } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { ApiTags } from "@nestjs/swagger";
import type { DevicePlatform } from "@erp/database";
import {
  changePasswordSchema,
  emailLoginSchema,
  forgotPasswordSchema,
  googleLoginSchema,
  refreshSchema,
  registerSchema,
  requestOtpSchema,
  resetPasswordSchema,
  verifyOtpSchema,
  verifyPhoneSchema,
} from "@erp/validation";
import type { Request, Response } from "express";
import type { z } from "zod";
import { CurrentUser, Public } from "../common/decorators";
import { AppException } from "../common/errors";
import { ZodPipe } from "../common/zod.pipe";
import { ApiZodBody } from "../common/zod-swagger";
import type { AuthContext } from "./auth-context";
import { type AuthResult, AuthService } from "./auth.service";
import { OtpService } from "./otp.service";
import type { ClientInfo } from "./token.service";
import { TokenService } from "./token.service";

export const REFRESH_COOKIE = "erp_rt";
const REFRESH_COOKIE_PATH = "/api/v1/auth";
const STRICT = { default: { limit: 10, ttl: 60_000 } };

function clientInfo(req: Request): ClientInfo {
  const raw = req.header("x-client-platform")?.toUpperCase();
  const platform = raw === "ANDROID" || raw === "IOS" || raw === "WEB" ? (raw as DevicePlatform) : null;
  return { platform, userAgent: req.header("user-agent") ?? null, ipAddress: req.ip ?? null };
}

/** Mobile apps keep the refresh token in secure storage; browsers get an httpOnly cookie. */
function isNativeApp(req: Request): boolean {
  const p = req.header("x-client-platform")?.toUpperCase();
  return p === "ANDROID" || p === "IOS";
}

@ApiTags("auth")
@Controller("auth")
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly otp: OtpService,
    private readonly tokens: TokenService,
  ) {}

  private respond(req: Request, res: Response, result: Pick<AuthResult, "tokens"> & Partial<AuthResult>) {
    const { tokens } = result;
    const native = isNativeApp(req);
    if (!native) {
      res.cookie(REFRESH_COOKIE, tokens.refreshToken, {
        httpOnly: true,
        secure: req.secure || process.env.NODE_ENV === "production",
        sameSite: "strict",
        path: REFRESH_COOKIE_PATH,
        expires: tokens.refreshExpiresAt,
      });
    }
    return {
      data: {
        accessToken: tokens.accessToken,
        expiresIn: tokens.expiresIn,
        ...(native ? { refreshToken: tokens.refreshToken, refreshExpiresAt: tokens.refreshExpiresAt } : {}),
        ...(result.user ? { user: result.user, isNewUser: result.isNewUser } : {}),
      },
    };
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post("otp/request")
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiZodBody(requestOtpSchema)
  async requestOtp(@Req() req: Request, @Body(new ZodPipe(requestOtpSchema)) body: z.infer<typeof requestOtpSchema>) {
    // Password-reset codes only go to registered numbers, but the response is identical either way.
    if (body.purpose === "RESET_PASSWORD") {
      if (!(await this.auth.phoneRegistered(body.phone))) return { data: { expiresIn: 300, resendIn: 30 } };
    }
    return { data: await this.otp.send(body.phone, body.purpose, req.ip ?? null) };
  }

  @Public()
  @Throttle(STRICT)
  @Post("otp/verify")
  @HttpCode(HttpStatus.OK)
  @ApiZodBody(verifyOtpSchema)
  async verifyOtp(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body(new ZodPipe(verifyOtpSchema)) body: z.infer<typeof verifyOtpSchema>) {
    return this.respond(req, res, await this.auth.verifyOtpLogin(body, clientInfo(req)));
  }

  @Public()
  @Throttle(STRICT)
  @Post("register")
  @ApiZodBody(registerSchema)
  async register(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body(new ZodPipe(registerSchema)) body: z.infer<typeof registerSchema>) {
    return this.respond(req, res, await this.auth.register(body, clientInfo(req)));
  }

  @Public()
  @Throttle(STRICT)
  @Post("login")
  @HttpCode(HttpStatus.OK)
  @ApiZodBody(emailLoginSchema)
  async login(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body(new ZodPipe(emailLoginSchema)) body: z.infer<typeof emailLoginSchema>) {
    return this.respond(req, res, await this.auth.loginWithPassword(body, clientInfo(req)));
  }

  @Public()
  @Throttle(STRICT)
  @Post("google")
  @HttpCode(HttpStatus.OK)
  @ApiZodBody(googleLoginSchema)
  async google(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body(new ZodPipe(googleLoginSchema)) body: z.infer<typeof googleLoginSchema>) {
    return this.respond(req, res, await this.auth.loginWithGoogle(body, clientInfo(req)));
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post("refresh")
  @HttpCode(HttpStatus.OK)
  @ApiZodBody(refreshSchema)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body(new ZodPipe(refreshSchema)) body: z.infer<typeof refreshSchema>) {
    const cookies = (req as Request & { cookies?: Record<string, string> }).cookies ?? {};
    const token = body.refreshToken ?? cookies[REFRESH_COOKIE];
    if (!token) throw AppException.unauthenticated("Sign in to continue");
    try {
      return this.respond(req, res, { tokens: await this.tokens.rotate(token, clientInfo(req)) });
    } catch (err) {
      res.clearCookie(REFRESH_COOKIE, { path: REFRESH_COOKIE_PATH });
      throw err;
    }
  }

  @Post("logout")
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(@CurrentUser() user: AuthContext, @Res({ passthrough: true }) res: Response) {
    await this.tokens.revoke(user.sessionId);
    res.clearCookie(REFRESH_COOKIE, { path: REFRESH_COOKIE_PATH });
  }

  @Post("logout-all")
  @HttpCode(HttpStatus.NO_CONTENT)
  async logoutAll(@CurrentUser() user: AuthContext, @Res({ passthrough: true }) res: Response) {
    await this.tokens.revokeAll(user.userId);
    res.clearCookie(REFRESH_COOKIE, { path: REFRESH_COOKIE_PATH });
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post("password/forgot")
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiZodBody(forgotPasswordSchema)
  async forgot(@Body(new ZodPipe(forgotPasswordSchema)) body: z.infer<typeof forgotPasswordSchema>) {
    await this.auth.forgotPassword(body.email);
    return { data: { message: "If an account exists for this email, a reset link has been sent." } };
  }

  @Public()
  @Throttle(STRICT)
  @Post("password/reset")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiZodBody(resetPasswordSchema)
  async reset(@Req() req: Request, @Body(new ZodPipe(resetPasswordSchema)) body: z.infer<typeof resetPasswordSchema>) {
    await this.auth.resetPassword(body, req.ip ?? null);
  }

  @Throttle(STRICT)
  @Post("password/change")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiZodBody(changePasswordSchema)
  async change(@CurrentUser() user: AuthContext, @Body(new ZodPipe(changePasswordSchema)) body: z.infer<typeof changePasswordSchema>) {
    await this.auth.changePassword(user.userId, user.sessionId, body);
  }

  @Throttle(STRICT)
  @Post("phone/verify")
  @HttpCode(HttpStatus.OK)
  @ApiZodBody(verifyPhoneSchema)
  async verifyPhone(@CurrentUser() user: AuthContext, @Body(new ZodPipe(verifyPhoneSchema)) body: z.infer<typeof verifyPhoneSchema>) {
    return { data: await this.auth.verifyPhone(user.userId, body.phone, body.code) };
  }

  @Get("me")
  async me(@CurrentUser() user: AuthContext) {
    return {
      data: {
        ...(await this.auth.me(user.userId)),
        roles: user.roles,
        permissions: [...user.permissions].sort(),
        branchId: user.branchId,
      },
    };
  }
}
