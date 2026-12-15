import { Injectable } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service";
import { RedisService } from "../common/redis";
import type { CachedAuthState } from "./auth-context";

const TTL_SECONDS = 60;

/**
 * Resolves a session's live auth state (account status, revocation, roles,
 * permissions per branch) and caches it in Redis for 60 s. Logout, role
 * changes and account blocks call `invalidate*` so changes apply immediately.
 */
@Injectable()
export class AuthStateService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  private key(sessionId: string) {
    return `auth:session:${sessionId}`;
  }

  async get(userId: string, sessionId: string): Promise<CachedAuthState | null> {
    const cached = await this.redis.get(this.key(sessionId));
    if (cached) return JSON.parse(cached) as CachedAuthState;

    const session = await this.prisma.authSession.findUnique({
      where: { id: sessionId },
      select: {
        userId: true,
        revokedAt: true,
        expiresAt: true,
        user: {
          select: {
            type: true,
            status: true,
            deletedAt: true,
            staffProfile: { select: { branchId: true, isActive: true } },
            userRoles: {
              select: {
                branchId: true,
                role: { select: { code: true, rolePermissions: { select: { permission: { select: { code: true } } } } } },
              },
            },
          },
        },
      },
    });
    if (!session || session.userId !== userId) return null;

    const { user } = session;
    const globalPermissions = new Set<string>();
    const branchPermissions: Record<string, string[]> = {};
    for (const ur of user.userRoles) {
      const codes = ur.role.rolePermissions.map((rp) => rp.permission.code);
      if (ur.branchId) branchPermissions[ur.branchId] = [...new Set([...(branchPermissions[ur.branchId] ?? []), ...codes])];
      else codes.forEach((c) => globalPermissions.add(c));
    }
    const staffInactive = user.type !== "CUSTOMER" && user.staffProfile !== null && !user.staffProfile.isActive;
    const state: CachedAuthState = {
      userId,
      type: user.type as CachedAuthState["type"],
      active: user.status === "ACTIVE" && user.deletedAt === null && !staffInactive,
      sessionRevoked: session.revokedAt !== null || session.expiresAt < new Date(),
      homeBranchId: user.staffProfile?.branchId ?? null,
      roles: [...new Set(user.userRoles.map((ur) => ur.role.code))],
      globalPermissions: [...globalPermissions],
      branchPermissions,
    };
    await this.redis.set(this.key(sessionId), JSON.stringify(state), "EX", TTL_SECONDS);
    return state;
  }

  async invalidateSession(sessionId: string): Promise<void> {
    await this.redis.del(this.key(sessionId));
  }

  /** Call after role/permission/status changes for a user. */
  async invalidateUser(userId: string): Promise<void> {
    const sessions = await this.prisma.authSession.findMany({ where: { userId }, select: { id: true } });
    if (sessions.length) await this.redis.del(...sessions.map((s) => this.key(s.id)));
  }

  /** Call after a role's permissions change. */
  async invalidateRole(roleId: string): Promise<void> {
    const sessions = await this.prisma.authSession.findMany({
      where: { revokedAt: null, user: { userRoles: { some: { roleId } } } },
      select: { id: true },
    });
    if (sessions.length) await this.redis.del(...sessions.map((s) => this.key(s.id)));
  }
}
