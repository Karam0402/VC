import { createParamDecorator, type ExecutionContext, SetMetadata } from "@nestjs/common";
import type { PermissionCode } from "@erp/shared-types";
import type { AuthContext } from "../auth/auth-context";

export const IS_PUBLIC = "erp:isPublic";
export const REQUIRED_PERMISSIONS = "erp:permissions";
export const ALLOWED_USER_TYPES = "erp:userTypes";
export const IDEMPOTENT = "erp:idempotent";

/** No access token needed. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Caller must hold ALL listed permission codes (in the active branch). */
export const RequirePermissions = (...permissions: PermissionCode[]) => SetMetadata(REQUIRED_PERMISSIONS, permissions);

/** Caller must hold at least ONE of the listed permission codes (e.g. the baker who records it, or the manager). */
export const RequireAnyPermission = (...permissions: PermissionCode[]) => SetMetadata(REQUIRED_PERMISSIONS, { any: permissions });
export type RequiredPermissions = PermissionCode[] | { any: PermissionCode[] };

/** Restrict an endpoint to user types, e.g. @UserTypes("CUSTOMER"). */
export const UserTypes = (...types: Array<"CUSTOMER" | "STAFF" | "ADMIN">) => SetMetadata(ALLOWED_USER_TYPES, types);

/** Require an Idempotency-Key header and replay the stored response for repeats. */
export const Idempotent = () => SetMetadata(IDEMPOTENT, true);

export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): AuthContext => {
  const req = ctx.switchToHttp().getRequest<{ auth?: AuthContext }>();
  if (!req.auth) throw new Error("CurrentUser used on a public route");
  return req.auth;
});
