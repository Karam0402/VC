import { Inject, Injectable } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { DevicePlatform } from "@erp/database";
import { ENV, type Env } from "../config/env";
import { PrismaService } from "../common/prisma.service";
import { AppException } from "../common/errors";
import type { AccessTokenClaims } from "./auth-context";
import { AuthStateService } from "./auth-state.service";

export interface ClientInfo {
  platform?: DevicePlatform | null;
  userAgent?: string | null;
  ipAddress?: string | null;
}

export interface IssuedTokens {
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
  refreshExpiresAt: Date;
  sessionId: string;
}

const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");

/**
 * Access token: short-lived HS256 JWT { sub, sid, typ }.
 * Refresh token: "<sessionId>.<256-bit random>", stored only as SHA-256.
 * Every refresh revokes the old session row and creates a new one linked by
 * replaced_by_id. Presenting an already-rotated token means it was stolen or
 * replayed, so the whole chain is revoked (refresh token reuse detection).
 */
@Injectable()
export class TokenService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    private readonly authState: AuthStateService,
  ) {}

  async issue(user: { id: string; type: AccessTokenClaims["typ"] }, client: ClientInfo): Promise<IssuedTokens> {
    const secret = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + this.env.JWT_REFRESH_TTL_DAYS * 86_400_000);
    const session = await this.prisma.authSession.create({
      data: {
        userId: user.id,
        refreshTokenHash: sha256(secret),
        platform: client.platform ?? null,
        userAgent: client.userAgent?.slice(0, 512) ?? null,
        ipAddress: client.ipAddress ?? null,
        expiresAt,
      },
    });
    return this.buildTokens(user, session.id, secret, expiresAt);
  }

  async rotate(refreshToken: string, client: ClientInfo): Promise<IssuedTokens> {
    const [sessionId, secret] = refreshToken.split(".");
    if (!sessionId || !secret || !/^[0-9a-f-]{36}$/i.test(sessionId)) throw AppException.unauthenticated("Invalid refresh token");

    const session = await this.prisma.authSession.findUnique({
      where: { id: sessionId },
      include: { user: { select: { id: true, type: true, status: true, deletedAt: true } } },
    });
    if (!session || !safeEqual(session.refreshTokenHash, sha256(secret))) {
      throw AppException.unauthenticated("Invalid refresh token");
    }
    if (session.revokedAt) {
      if (session.replacedById) await this.revokeChain(session.replacedById); // reuse detected
      throw AppException.unauthenticated("Session ended, please sign in again");
    }
    if (session.expiresAt < new Date()) throw AppException.unauthenticated("Session expired, please sign in again");
    if (session.user.status !== "ACTIVE" || session.user.deletedAt) {
      throw AppException.forbidden("This account is not active", "ACCOUNT_INACTIVE");
    }

    const newSecret = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + this.env.JWT_REFRESH_TTL_DAYS * 86_400_000);
    const next = await this.prisma.$transaction(async (tx) => {
      // Conditional revoke: if two refreshes race, only one wins.
      const revoked = await tx.authSession.updateMany({
        where: { id: session.id, revokedAt: null },
        data: { revokedAt: new Date(), lastUsedAt: new Date() },
      });
      if (revoked.count !== 1) throw AppException.unauthenticated("Session ended, please sign in again");
      const created = await tx.authSession.create({
        data: {
          userId: session.userId,
          refreshTokenHash: sha256(newSecret),
          platform: client.platform ?? session.platform,
          userAgent: client.userAgent?.slice(0, 512) ?? session.userAgent,
          ipAddress: client.ipAddress ?? null,
          expiresAt,
        },
      });
      await tx.authSession.update({ where: { id: session.id }, data: { replacedById: created.id } });
      return created;
    });
    await this.authState.invalidateSession(session.id);
    return this.buildTokens({ id: session.user.id, type: session.user.type as AccessTokenClaims["typ"] }, next.id, newSecret, expiresAt);
  }

  async revoke(sessionId: string): Promise<void> {
    await this.prisma.authSession.updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: new Date() } });
    await this.authState.invalidateSession(sessionId);
  }

  async revokeAll(userId: string): Promise<void> {
    await this.prisma.authSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
    await this.authState.invalidateUser(userId);
  }

  async revokeOthers(userId: string, keepSessionId: string): Promise<void> {
    await this.prisma.authSession.updateMany({
      where: { userId, revokedAt: null, id: { not: keepSessionId } },
      data: { revokedAt: new Date() },
    });
    await this.authState.invalidateUser(userId);
  }

  private async revokeChain(startId: string): Promise<void> {
    let id: string | null = startId;
    for (let i = 0; id && i < 1000; i++) {
      const s: { replacedById: string | null } | null = await this.prisma.authSession.findUnique({
        where: { id },
        select: { replacedById: true },
      });
      await this.revoke(id);
      id = s?.replacedById ?? null;
    }
  }

  private async buildTokens(
    user: { id: string; type: AccessTokenClaims["typ"] },
    sessionId: string,
    secret: string,
    refreshExpiresAt: Date,
  ): Promise<IssuedTokens> {
    const claims: AccessTokenClaims = { sub: user.id, sid: sessionId, typ: user.type };
    const accessToken = await this.jwt.signAsync(claims, { expiresIn: this.env.JWT_ACCESS_TTL_SECONDS, algorithm: "HS256" });
    return {
      accessToken,
      expiresIn: this.env.JWT_ACCESS_TTL_SECONDS,
      refreshToken: `${sessionId}.${secret}`,
      refreshExpiresAt,
      sessionId,
    };
  }
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}
