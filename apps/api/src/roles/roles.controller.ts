import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Put, Req } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { ALL_PERMISSIONS, PERMISSIONS, type PermissionCode } from "@erp/shared-types";
import { createRoleSchema, setRolePermissionsSchema, setUserRolesSchema, updateRoleSchema } from "@erp/validation";
import type { Request } from "express";
import type { z } from "zod";
import type { AuthContext } from "../auth/auth-context";
import { AuthStateService } from "../auth/auth-state.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser, RequirePermissions } from "../common/decorators";
import { AppException } from "../common/errors";
import { PrismaService } from "../common/prisma.service";
import { ZodPipe } from "../common/zod.pipe";
import { ApiZodBody } from "../common/zod-swagger";

const KNOWN = new Set<string>(ALL_PERMISSIONS);

function assertKnown(codes: string[]): PermissionCode[] {
  const unknown = codes.filter((c) => !KNOWN.has(c));
  if (unknown.length) throw AppException.validation(unknown.map((c) => ({ path: "permissions", message: `Unknown permission ${c}` })));
  return [...new Set(codes)] as PermissionCode[];
}

/** Owner-defined roles and permissions, and role assignment to staff accounts. */
@ApiTags("roles")
@Controller()
@RequirePermissions(PERMISSIONS.ROLES_MANAGE)
export class RolesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authState: AuthStateService,
    private readonly audit: AuditService,
  ) {}

  @Get("permissions")
  async permissions() {
    const data = await this.prisma.permission.findMany({ orderBy: [{ module: "asc" }, { code: "asc" }] });
    return { data };
  }

  @Get("roles")
  async list() {
    const roles = await this.prisma.role.findMany({
      orderBy: { name: "asc" },
      include: { rolePermissions: { include: { permission: true } }, _count: { select: { userRoles: true } } },
    });
    return {
      data: roles.map((r) => ({
        id: r.id,
        code: r.code,
        name: r.name,
        description: r.description,
        isSystem: r.isSystem,
        userCount: r._count.userRoles,
        permissions: r.rolePermissions.map((rp) => rp.permission.code).sort(),
      })),
    };
  }

  @Post("roles")
  @ApiZodBody(createRoleSchema)
  async create(@CurrentUser() auth: AuthContext, @Body(new ZodPipe(createRoleSchema)) body: z.infer<typeof createRoleSchema>) {
    const codes = assertKnown(body.permissions);
    const role = await this.prisma.$transaction(async (tx) => {
      const ids = await tx.permission.findMany({ where: { code: { in: codes } }, select: { id: true } });
      const created = await tx.role.create({
        data: {
          code: body.code,
          name: body.name,
          description: body.description ?? null,
          rolePermissions: { create: ids.map((p) => ({ permissionId: p.id })) },
        },
      });
      await this.audit.log({ actorId: auth.userId, action: "role.create", entityType: "role", entityId: created.id, after: { ...body, permissions: codes } }, tx);
      return created;
    });
    return { data: role };
  }

  @Patch("roles/:id")
  @ApiZodBody(updateRoleSchema)
  async update(
    @CurrentUser() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodPipe(updateRoleSchema)) body: z.infer<typeof updateRoleSchema>,
  ) {
    const before = await this.prisma.role.findUnique({ where: { id } });
    if (!before) throw AppException.notFound("Role");
    const role = await this.prisma.role.update({ where: { id }, data: body });
    await this.audit.log({ actorId: auth.userId, action: "role.update", entityType: "role", entityId: id, before, after: role });
    return { data: role };
  }

  @Put("roles/:id/permissions")
  @ApiZodBody(setRolePermissionsSchema)
  async setPermissions(
    @CurrentUser() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodPipe(setRolePermissionsSchema)) body: z.infer<typeof setRolePermissionsSchema>,
  ) {
    const codes = assertKnown(body.permissions);
    const role = await this.prisma.role.findUnique({ where: { id }, include: { rolePermissions: { include: { permission: true } } } });
    if (!role) throw AppException.notFound("Role");
    if (role.code === "OWNER") throw AppException.conflict("ROLE_LOCKED", "The Owner role always has every permission");
    if (role.code === "CUSTOMER" && codes.length) throw AppException.conflict("ROLE_LOCKED", "Customers cannot hold staff permissions");

    await this.prisma.$transaction(async (tx) => {
      const ids = await tx.permission.findMany({ where: { code: { in: codes } }, select: { id: true } });
      await tx.rolePermission.deleteMany({ where: { roleId: id } });
      await tx.rolePermission.createMany({ data: ids.map((p) => ({ roleId: id, permissionId: p.id })) });
      await this.audit.log(
        {
          actorId: auth.userId,
          action: "role.permissions_update",
          entityType: "role",
          entityId: id,
          before: role.rolePermissions.map((rp) => rp.permission.code).sort(),
          after: [...codes].sort(),
        },
        tx,
      );
    });
    await this.authState.invalidateRole(id);
    return { data: { id, permissions: [...codes].sort() } };
  }

  @Delete("roles/:id")
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string) {
    const role = await this.prisma.role.findUnique({ where: { id }, include: { _count: { select: { userRoles: true } } } });
    if (!role) throw AppException.notFound("Role");
    if (role.isSystem) throw AppException.conflict("ROLE_LOCKED", "Built-in roles cannot be deleted");
    if (role._count.userRoles > 0) throw AppException.conflict("ROLE_IN_USE", "Remove this role from all staff first");
    await this.prisma.role.delete({ where: { id } });
    await this.audit.log({ actorId: auth.userId, action: "role.delete", entityType: "role", entityId: id, before: role });
  }

  @Put("users/:id/roles")
  @ApiZodBody(setUserRolesSchema)
  async setUserRoles(
    @CurrentUser() auth: AuthContext,
    @Req() req: Request,
    @Param("id", ParseUUIDPipe) userId: string,
    @Body(new ZodPipe(setUserRolesSchema)) body: z.infer<typeof setUserRolesSchema>,
  ) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, include: { userRoles: { include: { role: true } } } });
    if (!user || user.deletedAt) throw AppException.notFound("User");
    if (user.type === "CUSTOMER") throw AppException.conflict("NOT_STAFF", "Create a staff account before assigning staff roles");

    const roles = await this.prisma.role.findMany({ where: { id: { in: body.roles.map((r) => r.roleId) } } });
    if (roles.length !== new Set(body.roles.map((r) => r.roleId)).size) throw AppException.notFound("Role");
    if (roles.some((r) => r.code === "CUSTOMER")) throw AppException.validation([{ path: "roles", message: "CUSTOMER is not a staff role" }]);

    const hadOwner = user.userRoles.some((ur) => ur.role.code === "OWNER");
    const keepsOwner = roles.some((r) => r.code === "OWNER");
    if (hadOwner !== keepsOwner && !auth.roles.includes("OWNER")) {
      throw AppException.forbidden("Only an owner can grant or remove the Owner role");
    }
    if (hadOwner && !keepsOwner) {
      const owners = await this.prisma.userRole.count({ where: { role: { code: "OWNER" }, user: { deletedAt: null, status: "ACTIVE" } } });
      if (owners <= 1) throw AppException.conflict("LAST_OWNER", "The business must keep at least one owner");
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.userRole.deleteMany({ where: { userId } });
      await tx.userRole.createMany({
        data: body.roles.map((r) => ({ userId, roleId: r.roleId, branchId: r.branchId, grantedById: auth.userId })),
      });
      await this.audit.log(
        {
          actorId: auth.userId,
          action: "user.roles_update",
          entityType: "user",
          entityId: userId,
          before: user.userRoles.map((ur) => ({ role: ur.role.code, branchId: ur.branchId })),
          after: body.roles.map((r) => ({ role: roles.find((x) => x.id === r.roleId)?.code, branchId: r.branchId })),
          ipAddress: req.ip ?? null,
        },
        tx,
      );
    });
    await this.authState.invalidateUser(userId);
    return { data: { userId, roles: body.roles } };
  }
}
