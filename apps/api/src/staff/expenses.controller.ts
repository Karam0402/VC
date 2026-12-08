import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Prisma } from "@erp/database";
import { PERMISSIONS } from "@erp/shared-types";
import { expenseCategorySchema, expenseQuerySchema, expenseSchema, updateExpenseSchema } from "@erp/validation";
import type { z } from "zod";
import type { AuthContext } from "../auth/auth-context";
import { AuditService } from "../common/audit.service";
import { CurrentUser, RequirePermissions, UserTypes } from "../common/decorators";
import { AppException } from "../common/errors";
import { pageMeta } from "../common/format";
import { PrismaService } from "../common/prisma.service";
import { ApiZodBody, ApiZodQuery } from "../common/zod-swagger";
import { ZodPipe } from "../common/zod.pipe";
import { branchFor } from "../inventory/branch";
import { istDate } from "./work.controller";

const D = (v: string) => new Prisma.Decimal(v);
const day = (s: string) => new Date(`${s}T00:00:00Z`);
type Row = Prisma.ExpenseGetPayload<{ include: { category: { select: { id: true; name: true } } } }>;

/** Shop running costs (rent, gas, electricity, salaries…) for profit and loss. */
@ApiTags("expenses")
@UserTypes("STAFF", "ADMIN")
@RequirePermissions(PERMISSIONS.EXPENSES_MANAGE)
@Controller()
export class ExpensesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private present(e: Row) {
    return { id: e.id, category: e.category, amount: e.amount.toFixed(2), taxAmount: e.taxAmount.toFixed(2), total: e.amount.plus(e.taxAmount).toFixed(2), expenseDate: e.expenseDate.toISOString().slice(0, 10), method: e.method, paidTo: e.paidTo, reference: e.reference, notes: e.notes, receiptUrl: e.receiptUrl, createdAt: e.createdAt };
  }

  @Get("expense-categories")
  async categories() {
    const rows = await this.prisma.expenseCategory.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });
    return { data: rows };
  }

  @Post("expense-categories")
  @ApiZodBody(expenseCategorySchema)
  async addCategory(@Body(new ZodPipe(expenseCategorySchema)) b: z.infer<typeof expenseCategorySchema>) {
    try {
      const c = await this.prisma.expenseCategory.create({ data: { name: b.name } });
      return { data: { id: c.id, name: c.name } };
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw AppException.conflict("CATEGORY_EXISTS", "That category already exists");
      throw e;
    }
  }

  @Get("expenses")
  @ApiZodQuery(expenseQuerySchema)
  async list(@CurrentUser() auth: AuthContext, @Query(new ZodPipe(expenseQuerySchema)) q: z.infer<typeof expenseQuerySchema>) {
    const branchId = await branchFor(this.prisma, auth);
    const where: Prisma.ExpenseWhereInput = {
      branchId,
      deletedAt: null,
      ...(q.from || q.to ? { expenseDate: { ...(q.from ? { gte: day(q.from) } : {}), ...(q.to ? { lte: day(q.to) } : {}) } } : {}),
      ...(q.categoryId ? { categoryId: q.categoryId } : {}),
      ...(q.q ? { OR: [{ paidTo: { contains: q.q, mode: "insensitive" } }, { notes: { contains: q.q, mode: "insensitive" } }, { reference: { contains: q.q, mode: "insensitive" } }] } : {}),
    };
    const [rows, total, sum] = await this.prisma.$transaction([
      this.prisma.expense.findMany({ where, include: { category: { select: { id: true, name: true } } }, orderBy: [{ expenseDate: "desc" }, { createdAt: "desc" }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      this.prisma.expense.count({ where }),
      this.prisma.expense.aggregate({ where, _sum: { amount: true, taxAmount: true } }),
    ]);
    return { data: rows.map((e) => this.present(e)), meta: { ...pageMeta(q.page, q.pageSize, total), total: (sum._sum.amount ?? D("0")).plus(sum._sum.taxAmount ?? D("0")).toFixed(2) } };
  }

  @Post("expenses")
  @ApiZodBody(expenseSchema)
  async create(@CurrentUser() auth: AuthContext, @Body(new ZodPipe(expenseSchema)) b: z.infer<typeof expenseSchema>) {
    const branchId = await branchFor(this.prisma, auth);
    if (b.expenseDate > istDate()) throw AppException.validation([{ path: "expenseDate", message: "The date can't be in the future" }]);
    if (!(await this.prisma.expenseCategory.findFirst({ where: { id: b.categoryId, isActive: true } }))) throw AppException.validation([{ path: "categoryId", message: "Choose a category" }]);
    const e = await this.prisma.expense.create({
      data: { branchId, categoryId: b.categoryId, amount: D(b.amount), taxAmount: D(b.taxAmount), expenseDate: day(b.expenseDate), method: b.method, paidTo: b.paidTo ?? null, reference: b.reference ?? null, notes: b.notes ?? null, receiptUrl: b.receiptUrl ?? null, createdById: auth.userId },
      include: { category: { select: { id: true, name: true } } },
    });
    await this.audit.log({ actorId: auth.userId, branchId, action: "expense.create", entityType: "expense", entityId: e.id, after: b });
    return { data: this.present(e) };
  }

  @Patch("expenses/:id")
  @ApiZodBody(updateExpenseSchema)
  async update(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(updateExpenseSchema)) b: z.infer<typeof updateExpenseSchema>) {
    const before = await this.prisma.expense.findFirst({ where: { id, deletedAt: null } });
    if (!before) throw AppException.notFound("Expense");
    if (b.expenseDate && b.expenseDate > istDate()) throw AppException.validation([{ path: "expenseDate", message: "The date can't be in the future" }]);
    const e = await this.prisma.expense.update({
      where: { id },
      data: {
        ...(b.categoryId ? { categoryId: b.categoryId } : {}),
        ...(b.amount ? { amount: D(b.amount) } : {}),
        ...(b.taxAmount ? { taxAmount: D(b.taxAmount) } : {}),
        ...(b.expenseDate ? { expenseDate: day(b.expenseDate) } : {}),
        ...(b.method ? { method: b.method } : {}),
        ...(b.paidTo !== undefined ? { paidTo: b.paidTo || null } : {}),
        ...(b.reference !== undefined ? { reference: b.reference || null } : {}),
        ...(b.notes !== undefined ? { notes: b.notes || null } : {}),
      },
      include: { category: { select: { id: true, name: true } } },
    });
    await this.audit.log({ actorId: auth.userId, action: "expense.update", entityType: "expense", entityId: id, before: { amount: before.amount.toFixed(2), expenseDate: before.expenseDate }, after: b });
    return { data: this.present(e) };
  }

  @Delete("expenses/:id")
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string) {
    const n = await this.prisma.expense.updateMany({ where: { id, deletedAt: null }, data: { deletedAt: new Date() } });
    if (n.count !== 1) throw AppException.notFound("Expense");
    await this.audit.log({ actorId: auth.userId, action: "expense.delete", entityType: "expense", entityId: id });
  }
}
