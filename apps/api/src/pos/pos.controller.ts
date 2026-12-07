import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Res,
} from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { Prisma } from "@erp/database";
import { PERMISSIONS } from "@erp/shared-types";
import {
  cancelPosSaleSchema,
  cashMovementSchema,
  closeSessionSchema,
  createPosSaleSchema,
  dayReportQuerySchema,
  openSessionSchema,
  posCartSchema,
  posRefundSchema,
  posSaleQuerySchema,
  quickCustomerSchema,
  setPosPinSchema,
} from "@erp/validation";
import { z } from "zod";
import type { AuthContext } from "../auth/auth-context";
import { AuditService } from "../common/audit.service";
import {
  CurrentUser,
  Idempotent,
  RequirePermissions,
  UserTypes,
} from "../common/decorators";
import { AppException } from "../common/errors";
import { pageMeta } from "../common/format";
import { PrismaService } from "../common/prisma.service";
import { ApiZodBody, ApiZodQuery } from "../common/zod-swagger";
import { ZodPipe } from "../common/zod.pipe";
import { addDays, istDate, istStartOfDay } from "../commerce/time";
import { PosService, presentSale, saleInclude } from "./pos.service";
import { receiptEscPos, receiptLines, receiptText } from "./receipt";

const createWithResume = createPosSaleSchema.extend({
  resumeHeldId: z.uuid().optional(),
});
const receiptQuery = z.object({
  width: z.enum(["58", "80"]).optional(),
  format: z.enum(["json", "escpos"]).default("json"),
});

@ApiTags("pos")
@UserTypes("STAFF", "ADMIN")
@RequirePermissions(PERMISSIONS.POS_ACCESS)
@Controller("pos")
export class PosController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pos: PosService,
    private readonly audit: AuditService,
  ) {}

  private async branchOf(auth: AuthContext): Promise<string> {
    if (auth.branchId) return auth.branchId;
    const s = await this.pos.currentSession(auth.userId);
    if (s) return s.branchId;
    return (
      await this.prisma.branch.findFirstOrThrow({
        where: { deletedAt: null, isActive: true },
        orderBy: { createdAt: "asc" },
      })
    ).id;
  }

  // ------------------------------------------------------------ set-up

  /** Everything the till needs to start: tills, my open shift, my PIN status, and what I'm allowed to do. */
  @Get("bootstrap")
  async bootstrap(@CurrentUser() auth: AuthContext) {
    const branchId = await this.branchOf(auth);
    const [terminals, session, profile, settings] = await Promise.all([
      this.prisma.posTerminal.findMany({
        where: { branchId, isActive: true },
        orderBy: { code: "asc" },
        include: {
          sessions: {
            where: { status: "OPEN" },
            select: {
              id: true,
              openedBy: { select: { user: { select: { fullName: true } } } },
            },
          },
        },
      }),
      this.pos.currentSession(auth.userId),
      this.prisma.staffProfile.findUnique({
        where: { userId: auth.userId },
        select: { posPinHash: true },
      }),
      this.prisma.businessSettings.findFirst({
        select: {
          loyaltyPointValue: true,
          loyaltyPointsPerRupee: true,
          pricesIncludeTax: true,
        },
      }),
    ]);
    return {
      data: {
        branchId,
        terminals: terminals.map((t) => ({
          id: t.id,
          code: t.code,
          name: t.name,
          paperWidthMm: ((t.printerConfig as { paperWidthMm?: number })
            .paperWidthMm === 58
            ? 58
            : 80) as 58 | 80,
          openBy: t.sessions[0]?.openedBy.user.fullName ?? null,
        })),
        session: session
          ? {
              id: session.id,
              terminalId: session.terminalId,
              terminal: session.terminal.name,
              openedAt: session.openedAt,
              openingCash: session.openingCash.toFixed(2),
            }
          : null,
        hasPin: !!profile?.posPinHash,
        can: {
          discount: auth.permissions.has(PERMISSIONS.POS_DISCOUNT),
          cancel: auth.permissions.has(PERMISSIONS.POS_CANCEL_BILL),
          refund: auth.permissions.has(PERMISSIONS.POS_REFUND),
          cashMovement: auth.permissions.has(PERMISSIONS.POS_CASH_MOVEMENT),
          closeShift: auth.permissions.has(PERMISSIONS.POS_SESSION_CLOSE),
        },
        loyalty: {
          pointValue: settings?.loyaltyPointValue.toFixed(2) ?? "0.00",
          pointsPerRupee: Number(settings?.loyaltyPointsPerRupee ?? 0),
        },
      },
    };
  }

  /** The counter menu: products on sale at the counter, with sizes, barcodes and add-ons. */
  @Get("catalog")
  async catalog() {
    const products = await this.prisma.product.findMany({
      where: {
        deletedAt: null,
        isActive: true,
        availableInPos: true,
        category: { deletedAt: null },
      },
      orderBy: [{ totalSold: "desc" }, { name: "asc" }],
      include: {
        category: { select: { id: true, name: true } },
        taxRate: { select: { rate: true } },
        images: {
          orderBy: [{ isPrimary: "desc" }, { displayOrder: "asc" }],
          take: 1,
          select: { url: true },
        },
        variants: {
          where: { deletedAt: null, isActive: true },
          orderBy: [{ isDefault: "desc" }, { displayOrder: "asc" }],
        },
        addons: {
          where: { deletedAt: null, isActive: true },
          orderBy: { displayOrder: "asc" },
        },
      },
    });
    const items = products
      .filter((p) => p.variants.length && !p.isCustomCake)
      .map((p) => ({
        id: p.id,
        name: p.name,
        category: p.category,
        dietType: p.dietType,
        imageUrl: p.images[0]?.url ?? null,
        taxRate: p.taxRate ? Number(p.taxRate.rate) : 0,
        variants: p.variants.map((v) => ({
          id: v.id,
          name: v.name,
          sku: v.sku,
          barcode: v.barcode,
          price: v.sellingPrice.toFixed(2),
          mrp: v.mrp.toFixed(2),
        })),
        addons: p.addons.map((a) => ({
          id: a.id,
          groupName: a.groupName,
          name: a.name,
          price: a.price.toFixed(2),
          maxQuantity: a.maxQuantity,
        })),
      }));
    const categories = [
      ...new Map(items.map((i) => [i.category.id, i.category])).values(),
    ].sort((a, b) => a.name.localeCompare(b.name));
    return { data: { categories, products: items } };
  }

  @Put("my-pin")
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions()
  @ApiZodBody(setPosPinSchema)
  async setPin(
    @CurrentUser() auth: AuthContext,
    @Body(new ZodPipe(setPosPinSchema)) body: z.infer<typeof setPosPinSchema>,
  ) {
    await this.pos.setPin(auth.userId, body.pin, body.currentPassword);
  }

  // ---------------------------------------------------------- customers

  @Get("customers")
  async findCustomers(@Query("q") q: string | undefined) {
    const term = (q ?? "").trim();
    if (term.length < 3) return { data: [] };
    const digits = term.replace(/\D/g, "");
    const rows = await this.prisma.user.findMany({
      where: {
        type: "CUSTOMER",
        deletedAt: null,
        OR: [
          ...(digits.length >= 3
            ? [{ phone: { contains: digits.slice(-10) } }]
            : []),
          { fullName: { contains: term, mode: "insensitive" } },
        ],
      },
      select: {
        id: true,
        fullName: true,
        phone: true,
        loyaltyBalance: true,
        status: true,
      },
      take: 8,
      orderBy: { lastLoginAt: { sort: "desc", nulls: "last" } },
    });
    return { data: rows };
  }

  @Post("customers")
  @ApiZodBody(quickCustomerSchema)
  async createCustomer(
    @CurrentUser() auth: AuthContext,
    @Body(new ZodPipe(quickCustomerSchema))
    body: z.infer<typeof quickCustomerSchema>,
  ) {
    const existing = await this.prisma.user.findFirst({
      where: { phone: body.phone, deletedAt: null },
      select: {
        id: true,
        type: true,
        fullName: true,
        phone: true,
        loyaltyBalance: true,
        status: true,
      },
    });
    if (existing) {
      if (existing.type !== "CUSTOMER")
        throw AppException.conflict(
          "PHONE_IN_USE",
          "This phone number belongs to a staff account",
        );
      const { type: _t, ...c } = existing;
      return { data: c, meta: { existing: true } };
    }
    const u = await this.prisma.user.create({
      data: { type: "CUSTOMER", phone: body.phone, fullName: body.fullName },
      select: {
        id: true,
        fullName: true,
        phone: true,
        loyaltyBalance: true,
        status: true,
      },
    });
    await this.audit.log({
      actorId: auth.userId,
      action: "customer.create_pos",
      entityType: "user",
      entityId: u.id,
    });
    return { data: u, meta: { existing: false } };
  }

  // ------------------------------------------------------------ shifts

  @Post("sessions")
  @ApiZodBody(openSessionSchema)
  async open(
    @CurrentUser() auth: AuthContext,
    @Body(new ZodPipe(openSessionSchema))
    body: z.infer<typeof openSessionSchema>,
  ) {
    const s = await this.pos.openSession(
      auth,
      body.terminalId,
      body.openingCash,
    );
    return {
      data: {
        id: s.id,
        terminalId: s.terminalId,
        openedAt: s.openedAt,
        openingCash: s.openingCash.toFixed(2),
      },
    };
  }

  @Get("sessions/:id/report")
  async report(
    @CurrentUser() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    const s = await this.pos.sessionFor(auth, id);
    if (
      s.openedBy.userId !== auth.userId &&
      !auth.permissions.has(PERMISSIONS.REPORTS_VIEW) &&
      !auth.permissions.has(PERMISSIONS.POS_CASH_MOVEMENT)
    )
      throw AppException.forbidden("You can only see your own shift");
    return { data: await this.pos.shiftReport(id) };
  }

  @Post("sessions/:id/cash")
  @RequirePermissions(PERMISSIONS.POS_ACCESS, PERMISSIONS.POS_CASH_MOVEMENT)
  @ApiZodBody(cashMovementSchema)
  async cash(
    @CurrentUser() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodPipe(cashMovementSchema))
    body: z.infer<typeof cashMovementSchema>,
  ) {
    const m = await this.pos.cashMovement(
      auth,
      id,
      body.type,
      body.amount,
      body.reason,
    );
    return { data: { id: m.id, type: m.type, amount: m.amount.toFixed(2) } };
  }

  @Post("sessions/:id/close")
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.POS_ACCESS, PERMISSIONS.POS_SESSION_CLOSE)
  @ApiZodBody(closeSessionSchema)
  async close(
    @CurrentUser() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodPipe(closeSessionSchema))
    body: z.infer<typeof closeSessionSchema>,
  ) {
    return {
      data: await this.pos.closeSession(auth, id, body.countedCash, body.notes),
    };
  }

  // ------------------------------------------------------------- bills

  /** Price a bill without saving it (the till calls this as items are added). */
  @Post("quote")
  @HttpCode(HttpStatus.OK)
  @ApiZodBody(posCartSchema)
  async quote(
    @CurrentUser() auth: AuthContext,
    @Body(new ZodPipe(posCartSchema)) body: z.infer<typeof posCartSchema>,
  ) {
    const branchId = await this.branchOf(auth);
    return {
      data: this.pos.presentQuote(await this.pos.compute(auth, branchId, body)),
    };
  }

  /** Complete (with payments) or hold a bill. Needs an Idempotency-Key so a double tap never bills twice. */
  @Post("sales")
  @Idempotent()
  @ApiZodBody(createWithResume)
  async create(
    @CurrentUser() auth: AuthContext,
    @Headers("idempotency-key") key: string | undefined,
    @Body(new ZodPipe(createWithResume)) body: z.infer<typeof createWithResume>,
  ) {
    if (!key || !/^[\w-]{8,64}$/.test(key))
      throw AppException.validation([
        {
          path: "Idempotency-Key",
          message: "Send a unique Idempotency-Key header (8-64 characters)",
        },
      ]);
    const sale = await this.pos.createSale(auth, body, `${auth.userId}:${key}`);
    return { data: presentSale(sale) };
  }

  @Get("sales")
  @ApiZodQuery(posSaleQuerySchema)
  async list(
    @CurrentUser() auth: AuthContext,
    @Query(new ZodPipe(posSaleQuerySchema))
    q: z.infer<typeof posSaleQuerySchema>,
  ) {
    const branchId = await this.branchOf(auth);
    const where: Prisma.PosSaleWhereInput = {
      branchId,
      ...(q.sessionId ? { sessionId: q.sessionId } : {}),
      ...(q.status
        ? { status: q.status }
        : { NOT: { status: "CANCELLED", billNumber: null } }),
      ...(q.date
        ? {
            createdAt: {
              gte: istStartOfDay(q.date),
              lt: istStartOfDay(addDays(q.date, 1)),
            },
          }
        : {}),
      ...(q.q
        ? {
            OR: [
              { billNumber: { contains: q.q, mode: "insensitive" } },
              { customerPhone: { contains: q.q.replace(/\D/g, "") || q.q } },
              { customerName: { contains: q.q, mode: "insensitive" } },
            ],
          }
        : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.posSale.findMany({
        where,
        include: saleInclude,
        orderBy: { createdAt: "desc" },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
      this.prisma.posSale.count({ where }),
    ]);
    return {
      data: rows.map(presentSale),
      meta: pageMeta(q.page, q.pageSize, total),
    };
  }

  @Get("sales/:id")
  async get(@Param("id", ParseUUIDPipe) id: string) {
    const s = await this.prisma.posSale.findUnique({
      where: { id },
      include: saleInclude,
    });
    if (!s) throw AppException.notFound("Bill");
    return { data: presentSale(s) };
  }

  @Delete("sales/:id")
  @HttpCode(HttpStatus.NO_CONTENT)
  async discard(
    @CurrentUser() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    await this.pos.discardHeld(auth, id);
  }

  @Post("sales/:id/cancel")
  @HttpCode(HttpStatus.OK)
  @ApiZodBody(cancelPosSaleSchema)
  async cancel(
    @CurrentUser() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodPipe(cancelPosSaleSchema))
    body: z.infer<typeof cancelPosSaleSchema>,
  ) {
    return {
      data: presentSale(
        await this.pos.cancelSale(auth, id, body.reason, body.approverPin),
      ),
    };
  }

  @Post("sales/:id/refunds")
  @ApiZodBody(posRefundSchema)
  async refund(
    @CurrentUser() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodPipe(posRefundSchema)) body: z.infer<typeof posRefundSchema>,
  ) {
    const r = await this.pos.refundItems(auth, id, body);
    return {
      data: {
        refund: {
          id: r.refund.id,
          amount: r.refund.amount.toFixed(2),
          method: r.refund.method,
          creditNoteNumber: r.refund.creditNoteNumber,
        },
        sale: presentSale(r.sale),
      },
    };
  }

  /** Receipt as text lines (for the browser print view) or raw ESC/POS bytes (`format=escpos`) for a printer bridge. */
  @Get("sales/:id/receipt")
  async receipt(
    @Param("id", ParseUUIDPipe) id: string,
    @Query(new ZodPipe(receiptQuery)) q: z.infer<typeof receiptQuery>,
    @Query("reprint") reprint: string | undefined,
    @Res() res: Response,
  ) {
    const sale = await this.prisma.posSale.findUnique({
      where: { id },
      include: { ...saleInclude, branch: true },
    });
    if (!sale) throw AppException.notFound("Bill");
    if (!sale.billNumber)
      throw AppException.conflict(
        "NOT_BILLED",
        "Held bills have no receipt yet",
      );
    const settings = await this.prisma.businessSettings.findFirst();
    const term = await this.prisma.posTerminal.findFirst({
      where: { sessions: { some: { id: sale.sessionId } } },
      select: { printerConfig: true },
    });
    const width = (
      q.width
        ? Number(q.width)
        : (term?.printerConfig as { paperWidthMm?: number } | null)
              ?.paperWidthMm === 58
          ? 58
          : 80
    ) as 58 | 80;
    const lines = receiptLines(
      sale,
      {
        businessName: settings?.businessName ?? sale.branch.name,
        legalName: settings?.legalName ?? null,
        gstin: sale.branch.gstin ?? settings?.gstin ?? null,
        fssai: settings?.fssaiLicenseNo ?? null,
        branch: sale.branch,
        footer:
          (settings?.invoiceConfig as { footerNote?: string } | null)
            ?.footerNote ?? null,
        reprint: reprint === "1",
      },
      width,
    );
    if (q.format === "escpos") {
      res.setHeader("Content-Type", "application/octet-stream");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${sale.billNumber.replace(/\//g, "-")}.bin"`,
      );
      res.end(
        Buffer.from(
          receiptEscPos(lines, {
            openDrawer:
              reprint !== "1" && sale.payments.some((p) => p.method === "CASH"),
          }),
        ),
      );
      return;
    }
    res.json({ data: { width, text: receiptText(lines, width), lines } });
  }

  // ----------------------------------------------------------- day close

  /** End-of-day summary for the branch: every shift with its cash count, and the day's totals. */
  @Get("reports/day")
  @RequirePermissions(PERMISSIONS.POS_ACCESS, PERMISSIONS.REPORTS_VIEW)
  @ApiZodQuery(dayReportQuerySchema)
  async day(
    @CurrentUser() auth: AuthContext,
    @Query(new ZodPipe(dayReportQuerySchema))
    q: z.infer<typeof dayReportQuerySchema>,
  ) {
    const branchId = await this.branchOf(auth);
    const date = q.date ?? istDate();
    const from = istStartOfDay(date);
    const to = istStartOfDay(addDays(date, 1));
    const sessions = await this.prisma.posSession.findMany({
      where: {
        branchId,
        OR: [
          { openedAt: { gte: from, lt: to } },
          { closedAt: { gte: from, lt: to } },
          { status: "OPEN" },
        ],
      },
      orderBy: { openedAt: "asc" },
      include: {
        terminal: { select: { name: true } },
        openedBy: { select: { user: { select: { fullName: true } } } },
      },
    });
    const totals = await this.pos.aggregate({ branchId, from, to });
    return {
      data: {
        date,
        ...totals,
        shifts: sessions.map((s) => ({
          id: s.id,
          terminal: s.terminal.name,
          cashier: s.openedBy.user.fullName,
          status: s.status,
          openedAt: s.openedAt,
          closedAt: s.closedAt,
          openingCash: s.openingCash.toFixed(2),
          expectedCash: s.expectedCash?.toFixed(2) ?? null,
          countedCash: s.countedCash?.toFixed(2) ?? null,
          variance: s.cashVariance?.toFixed(2) ?? null,
        })),
        openShifts: sessions.filter((s) => s.status === "OPEN").length,
      },
    };
  }
}
