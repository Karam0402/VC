import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Prisma } from "@erp/database";
import { PERMISSIONS } from "@erp/shared-types";
import { createStaffSchema, setStaffPasswordSchema, staffQuerySchema, updateStaffSchema } from "@erp/validation";
import { randomInt } from "node:crypto";
import type { z } from "zod";
import type { AuthContext } from "../auth/auth-context";
import { AuthStateService } from "../auth/auth-state.service";
import { PasswordService } from "../auth/password.service";
import { TokenService } from "../auth/token.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser, RequirePermissions, UserTypes } from "../common/decorators";
import { AppException } from "../common/errors";
import { pageMeta } from "../common/format";
import { PrismaService } from "../common/prisma.service";
import { ApiZodBody, ApiZodQuery } from "../common/zod-swagger";
import { ZodPipe } from "../common/zod.pipe";

const staffInclude = {
  user: { select: { id: true, fullName: true, email: true, phone: true, status: true, lastLoginAt: true, userRoles: { include: { role: { select: { id: true, code: true, name: true } }, branch: { select: { id: true, name: true } } } } } },
  branch: { select: { id: true, name: true } },
} satisfies Prisma.StaffProfileInclude;
type StaffRow = Prisma.StaffProfileGetPayload<{ include: typeof staffInclude }>;

const ymd = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/** Staff accounts: the person (sign-in), their job (staff profile) and what they may do (roles). */
@ApiTags("staff")
@UserTypes("STAFF", "ADMIN")
@RequirePermissions(PERMISSIONS.STAFF_VIEW)
@Controller("staff")
export class StaffController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    private readonly authState: AuthStateService,
    private readonly audit: AuditService,
  ) {}

  private present(s: StaffRow, canSeePay: boolean) {
    return {
      id: s.id,
      userId: s.userId,
      fullName: s.user.fullName,
      email: s.user.email,
      phone: s.user.phone,
      employeeCode: s.employeeCode,
      designation: s.designation,
      branch: s.branch,
      joiningDate: ymd(s.joiningDate),
      monthlySalary: canSeePay ? (s.monthlySalary?.toFixed(2) ?? null) : null,
      emergencyContact: s.emergencyContact,
      active: s.isActive && s.user.status === "ACTIVE",
      lastLoginAt: s.user.lastLoginAt,
      roles: s.user.userRoles.map((r) => ({ roleId: r.role.id, code: r.role.code, name: r.role.name, branch: r.branch })),
    };
  }

  @Get()
  @ApiZodQuery(staffQuerySchema)
  async list(@CurrentUser() auth: AuthContext, @Query(new ZodPipe(staffQuerySchema)) q: z.infer<typeof staffQuerySchema>) {
    const where: Prisma.StaffProfileWhereInput = {
      deletedAt: null,
      user: { deletedAt: null, type: { not: "CUSTOMER" } },
      ...(q.branchId ? { branchId: q.branchId } : {}),
      ...(q.status === "active" ? { isActive: true } : q.status === "inactive" ? { isActive: false } : {}),
      ...(q.q ? { OR: [{ user: { fullName: { contains: q.q, mode: "insensitive" } } }, { user: { email: { contains: q.q, mode: "insensitive" } } }, { user: { phone: { contains: q.q } } }, { employeeCode: { contains: q.q, mode: "insensitive" } }, { designation: { contains: q.q, mode: "insensitive" } }] } : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.staffProfile.findMany({ where, include: staffInclude, orderBy: [{ isActive: "desc" }, { user: { fullName: "asc" } }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      this.prisma.staffProfile.count({ where }),
    ]);
    const pay = auth.permissions.has(PERMISSIONS.STAFF_MANAGE);
    return { data: rows.map((s) => this.present(s, pay)), meta: pageMeta(q.page, q.pageSize, total) };
  }

  @Get(":id")
  async get(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string) {
    const s = await this.prisma.staffProfile.findFirst({ where: { id, deletedAt: null }, include: staffInclude });
    if (!s) throw AppException.notFound("Staff member");
    return { data: this.present(s, auth.permissions.has(PERMISSIONS.STAFF_MANAGE)) };
  }

  /** Only an owner may hand out (or take away) the Owner role. */
  private async checkRoles(auth: AuthContext, roleIds: string[], had: string[] = []) {
    const roles = await this.prisma.role.findMany({ where: { id: { in: roleIds } } });
    if (roles.length !== new Set(roleIds).size) throw AppException.validation([{ path: "roles", message: "Role not found" }]);
    if (roles.some((r) => r.code === "CUSTOMER")) throw AppException.validation([{ path: "roles", message: "Customer is not a staff role" }]);
    const grantsOwner = roles.some((r) => r.code === "OWNER") !== had.includes("OWNER");
    if (grantsOwner && !auth.roles.includes("OWNER")) throw AppException.forbidden("Only an owner can grant or remove the Owner role");
    return roles;
  }

  @Post()
  @RequirePermissions(PERMISSIONS.STAFF_MANAGE)
  @ApiZodBody(createStaffSchema)
  async create(@CurrentUser() auth: AuthContext, @Body(new ZodPipe(createStaffSchema)) b: z.infer<typeof createStaffSchema>) {
    const roles = await this.checkRoles(auth, b.roles.map((r) => r.roleId));
    const branch = await this.prisma.branch.findFirst({ where: { id: b.branchId, deletedAt: null } });
    if (!branch) throw AppException.validation([{ path: "branchId", message: "Branch not found" }]);
    const taken = await this.prisma.user.findFirst({ where: { OR: [...(b.email ? [{ email: b.email }] : []), ...(b.phone ? [{ phone: b.phone }] : [])] }, select: { email: true, phone: true } });
    if (taken) throw AppException.conflict("ACCOUNT_EXISTS", taken.email && taken.email === b.email ? "Someone already signs in with this email" : "Someone already signs in with this mobile number");
    const passwordHash = await this.passwords.hash(b.password);
    const created = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({ data: { type: roles.some((r) => r.code === "OWNER" || r.code === "ADMIN") ? "ADMIN" : "STAFF", fullName: b.fullName, email: b.email ?? null, phone: b.phone ?? null, passwordHash } });
      await tx.userRole.createMany({ data: b.roles.map((r) => ({ userId: user.id, roleId: r.roleId, branchId: r.branchId, grantedById: auth.userId })) });
      for (let i = 0; i < 5; i++) {
        const employeeCode = `EMP${randomInt(100000, 999999)}`;
        if (await tx.staffProfile.findUnique({ where: { employeeCode } })) continue;
        return tx.staffProfile.create({ data: { userId: user.id, branchId: b.branchId, employeeCode, designation: b.designation, joiningDate: b.joiningDate ? new Date(`${b.joiningDate}T00:00:00Z`) : null, monthlySalary: b.monthlySalary ? new Prisma.Decimal(b.monthlySalary) : null, emergencyContact: b.emergencyContact ?? null } });
      }
      throw new AppException("EMPLOYEE_CODE", "Could not create an employee code. Try again.", 503);
    });
    await this.audit.log({ actorId: auth.userId, branchId: b.branchId, action: "staff.create", entityType: "staff_profile", entityId: created.id, after: { fullName: b.fullName, email: b.email, phone: b.phone, roles: roles.map((r) => r.code) } });
    return this.get(auth, created.id);
  }

  @Patch(":id")
  @RequirePermissions(PERMISSIONS.STAFF_MANAGE)
  @ApiZodBody(updateStaffSchema)
  async update(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(updateStaffSchema)) b: z.infer<typeof updateStaffSchema>) {
    const s = await this.prisma.staffProfile.findFirst({ where: { id, deletedAt: null }, include: { user: { include: { userRoles: { include: { role: true } } } } } });
    if (!s) throw AppException.notFound("Staff member");
    if (s.user.userRoles.some((r) => r.role.code === "OWNER") && !auth.roles.includes("OWNER")) throw AppException.forbidden("Only an owner can change an owner's details");
    if (b.email === null && (b.phone === null || (b.phone === undefined && !s.user.phone))) throw AppException.validation([{ path: "email", message: "Keep an email or a mobile number to sign in with" }]);
    if (b.phone === null && (b.email === undefined && !s.user.email)) throw AppException.validation([{ path: "phone", message: "Keep an email or a mobile number to sign in with" }]);
    try {
      await this.prisma.$transaction([
        this.prisma.user.update({ where: { id: s.userId }, data: { ...(b.fullName !== undefined ? { fullName: b.fullName } : {}), ...(b.email !== undefined ? { email: b.email } : {}), ...(b.phone !== undefined ? { phone: b.phone } : {}) } }),
        this.prisma.staffProfile.update({
          where: { id },
          data: {
            ...(b.branchId !== undefined ? { branchId: b.branchId } : {}),
            ...(b.designation !== undefined ? { designation: b.designation } : {}),
            ...(b.joiningDate !== undefined ? { joiningDate: b.joiningDate ? new Date(`${b.joiningDate}T00:00:00Z`) : null } : {}),
            ...(b.monthlySalary !== undefined ? { monthlySalary: b.monthlySalary ? new Prisma.Decimal(b.monthlySalary) : null } : {}),
            ...(b.emergencyContact !== undefined ? { emergencyContact: b.emergencyContact } : {}),
          },
        }),
      ]);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw AppException.conflict("ACCOUNT_EXISTS", "Someone else already signs in with this email or mobile number");
      throw e;
    }
    await this.authState.invalidateUser(s.userId);
    await this.audit.log({ actorId: auth.userId, action: "staff.update", entityType: "staff_profile", entityId: id, after: { ...b, monthlySalary: b.monthlySalary !== undefined ? "changed" : undefined } });
    return this.get(auth, id);
  }

  /** Switch an account off: signs them out everywhere at once. Records (bills, tasks) stay. */
  @Post(":id/deactivate")
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.STAFF_MANAGE)
  async deactivate(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string) {
    const s = await this.prisma.staffProfile.findFirst({ where: { id, deletedAt: null }, include: { user: { include: { userRoles: { include: { role: true } } } } } });
    if (!s) throw AppException.notFound("Staff member");
    if (s.userId === auth.userId) throw AppException.conflict("SELF", "You can't switch off your own account");
    if (s.user.userRoles.some((r) => r.role.code === "OWNER")) {
      if (!auth.roles.includes("OWNER")) throw AppException.forbidden("Only an owner can switch off an owner");
      const owners = await this.prisma.userRole.count({ where: { role: { code: "OWNER" }, user: { deletedAt: null, status: "ACTIVE" } } });
      if (owners <= 1) throw AppException.conflict("LAST_OWNER", "The business must keep at least one owner");
    }
    const open = await this.prisma.posSession.count({ where: { openedById: id, status: "OPEN" } });
    if (open) throw AppException.conflict("SHIFT_OPEN", "Close their till shift first");
    await this.prisma.$transaction([this.prisma.staffProfile.update({ where: { id }, data: { isActive: false } }), this.prisma.user.update({ where: { id: s.userId }, data: { status: "SUSPENDED" } })]);
    await this.tokens.revokeAll(s.userId);
    await this.authState.invalidateUser(s.userId);
    await this.audit.log({ actorId: auth.userId, action: "staff.deactivate", entityType: "staff_profile", entityId: id });
    return this.get(auth, id);
  }

  @Post(":id/reactivate")
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.STAFF_MANAGE)
  async reactivate(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string) {
    const s = await this.prisma.staffProfile.findFirst({ where: { id, deletedAt: null } });
    if (!s) throw AppException.notFound("Staff member");
    await this.prisma.$transaction([this.prisma.staffProfile.update({ where: { id }, data: { isActive: true } }), this.prisma.user.update({ where: { id: s.userId }, data: { status: "ACTIVE" } })]);
    await this.authState.invalidateUser(s.userId);
    await this.audit.log({ actorId: auth.userId, action: "staff.reactivate", entityType: "staff_profile", entityId: id });
    return this.get(auth, id);
  }

  /** Set a new password for someone who forgot theirs (they are signed out everywhere). */
  @Post(":id/password")
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions(PERMISSIONS.STAFF_MANAGE)
  @ApiZodBody(setStaffPasswordSchema)
  async setPassword(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(setStaffPasswordSchema)) b: z.infer<typeof setStaffPasswordSchema>) {
    const s = await this.prisma.staffProfile.findFirst({ where: { id, deletedAt: null }, include: { user: { include: { userRoles: { include: { role: true } } } } } });
    if (!s) throw AppException.notFound("Staff member");
    if (s.user.userRoles.some((r) => r.role.code === "OWNER") && s.userId !== auth.userId) throw AppException.forbidden("An owner changes their own password from their profile");
    await this.prisma.user.update({ where: { id: s.userId }, data: { passwordHash: await this.passwords.hash(b.password) } });
    await this.tokens.revokeAll(s.userId);
    await this.authState.invalidateUser(s.userId);
    await this.audit.log({ actorId: auth.userId, action: "staff.password_set", entityType: "staff_profile", entityId: id });
  }
}
