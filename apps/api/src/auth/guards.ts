import { type CanActivate, type ExecutionContext, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { JwtService } from "@nestjs/jwt";
import type { PermissionCode } from "@erp/shared-types";
import type { Request } from "express";
import { ALLOWED_USER_TYPES, IS_PUBLIC, REQUIRED_PERMISSIONS, type RequiredPermissions } from "../common/decorators";
import { AppException } from "../common/errors";
import type { AccessTokenClaims, AuthContext } from "./auth-context";
import { AuthStateService } from "./auth-state.service";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Global guard #1: every route needs a valid access token unless @Public().
 * Also rejects revoked sessions and blocked accounts within the 60 s cache window,
 * and resolves the active branch for staff (`X-Branch-Id`).
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly authState: AuthStateService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [context.getHandler(), context.getClass()]);
    const req = context.switchToHttp().getRequest<Request & { auth?: AuthContext }>();
    const header = req.header("authorization");
    const token = header?.startsWith("Bearer ") ? header.slice(7) : undefined;

    if (!token) {
      if (isPublic) return true;
      throw AppException.unauthenticated("Sign in to continue");
    }

    let claims: AccessTokenClaims;
    try {
      claims = await this.jwt.verifyAsync<AccessTokenClaims>(token, { algorithms: ["HS256"] });
    } catch (err) {
      if (isPublic) return true; // a stale token must not break public pages
      const expired = (err as Error).name === "TokenExpiredError";
      throw AppException.unauthenticated(expired ? "Session expired" : "Invalid token", expired ? "TOKEN_EXPIRED" : "UNAUTHENTICATED");
    }

    const state = await this.authState.get(claims.sub, claims.sid);
    if (!state || state.sessionRevoked) {
      if (isPublic) return true;
      throw AppException.unauthenticated("Session ended, please sign in again");
    }
    if (!state.active) throw AppException.forbidden("This account is not active", "ACCOUNT_INACTIVE");

    let branchId: string | null = null;
    let permissions = new Set<string>(state.globalPermissions);
    if (state.type !== "CUSTOMER") {
      const requested = req.header("x-branch-id");
      if (requested && !UUID.test(requested)) throw AppException.validation([{ path: "X-Branch-Id", message: "Invalid branch id" }]);
      branchId = requested ?? state.homeBranchId;
      const branchScoped = branchId ? state.branchPermissions[branchId] : undefined;
      if (requested && state.globalPermissions.length === 0 && !branchScoped) {
        throw AppException.forbidden("You do not have access to this branch", "BRANCH_FORBIDDEN");
      }
      if (branchScoped) permissions = new Set([...permissions, ...branchScoped]);
    }

    req.auth = {
      userId: state.userId,
      sessionId: claims.sid,
      type: state.type,
      roles: state.roles,
      permissions: permissions as ReadonlySet<PermissionCode>,
      branchId,
    };
    return true;
  }
}

/** Global guard #2: enforces @RequirePermissions and @UserTypes. */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    const rule = this.reflector.getAllAndOverride<RequiredPermissions | undefined>(REQUIRED_PERMISSIONS, targets);
    const required = Array.isArray(rule) ? rule : rule?.any;
    const types = this.reflector.getAllAndOverride<string[] | undefined>(ALLOWED_USER_TYPES, targets);
    if (!required?.length && !types?.length) return true;

    const auth = context.switchToHttp().getRequest<{ auth?: AuthContext }>().auth;
    if (!auth) throw AppException.unauthenticated("Sign in to continue");
    if (types?.length && !types.includes(auth.type)) throw AppException.forbidden();
    const holds = (p: PermissionCode) => auth.permissions.has(p);
    if (required?.length && (auth.type === "CUSTOMER" || !(Array.isArray(rule) ? required.every(holds) : required.some(holds)))) {
      throw AppException.forbidden();
    }
    return true;
  }
}
