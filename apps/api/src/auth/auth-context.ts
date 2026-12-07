import type { PermissionCode } from "@erp/shared-types";

/** Who is calling. Attached to `req.auth` by JwtAuthGuard. */
export interface AuthContext {
  userId: string;
  sessionId: string;
  type: "CUSTOMER" | "STAFF" | "ADMIN";
  /** Role codes held by the user (any branch). */
  roles: string[];
  /** Permissions valid in the active branch (`X-Branch-Id`, else home branch). */
  permissions: ReadonlySet<PermissionCode>;
  /** Branch the request acts on, for staff. NULL for customers. */
  branchId: string | null;
}

/** Cached per session in Redis; branch is resolved per request from it. */
export interface CachedAuthState {
  userId: string;
  type: AuthContext["type"];
  active: boolean;
  sessionRevoked: boolean;
  homeBranchId: string | null;
  roles: string[];
  /** permissions granted in every branch */
  globalPermissions: string[];
  /** branchId -> permissions granted only in that branch */
  branchPermissions: Record<string, string[]>;
}

export interface AccessTokenClaims {
  sub: string;
  sid: string;
  typ: AuthContext["type"];
}
