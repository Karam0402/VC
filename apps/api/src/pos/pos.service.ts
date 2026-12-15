import { HttpStatus, Injectable } from "@nestjs/common";
import { fromJson, Prisma, toJson, type PaymentMethod, type PosSale, type PosSessionStatus } from "@erp/database";
import { paiseToRupees, pointsEarned, rupeesToPaise, type PermissionCode, type PricingResult } from "@erp/shared-types";
import type { CreatePosSaleInput, PosCartInput } from "@erp/validation";
import type { AuthContext } from "../auth/auth-context";
import { AuthStateService } from "../auth/auth-state.service";
import { StockService } from "../inventory/stock.service";
import { KitchenService } from "../kitchen/kitchen.service";
import { PasswordService } from "../auth/password.service";
import { AuditService } from "../common/audit.service";
import { DocumentNumberService } from "../common/document-number.service";
import { AppException } from "../common/errors";
import { PrismaService } from "../common/prisma.service";
import { RedisService } from "../common/redis";
import { CouponService } from "../commerce/coupon.service";
import { PricingService, type ResolvedLine } from "../commerce/pricing.service";

const D = (paise: number) => new Prisma.Decimal(paiseToRupees(paise));
const P = (d: Prisma.Decimal | null | undefined) => (d ? rupeesToPaise(d.toFixed(2)) : 0);

export const saleInclude = {
  items: { orderBy: { createdAt: "asc" } },
  payments: { orderBy: { createdAt: "asc" } },
  refunds: { orderBy: { createdAt: "asc" } },
  coupon: { select: { code: true } },
  cashier: { select: { user: { select: { fullName: true } } } },
  session: {
    select: { id: true, status: true, terminal: { select: { name: true } } },
  },
} satisfies Prisma.PosSaleInclude;
export type SaleRow = Prisma.PosSaleGetPayload<{ include: typeof saleInclude }>;

export interface PosComputation {
  branchId: string;
  lines: ResolvedLine[];
  priced: PricingResult;
  coupon: { id: string; code: string } | null;
  customer: {
    id: string;
    fullName: string | null;
    phone: string | null;
    loyaltyBalance: number;
  } | null;
  manualDiscountReason: string | null;
  pointsPerRupee: number;
}

/** Cash in the drawer moves with every sale, refund, pay-in and pay-out, so the expected count at close is explainable. */
export interface ShiftReport {
  sessionId: string;
  terminal: string;
  cashier: string | null;
  openedAt: Date;
  closedAt: Date | null;
  status: "OPEN" | "CLOSED";
  bills: number;
  held: number;
  gross: string;
  discounts: string;
  taxable: string;
  cgst: string;
  sgst: string;
  igst: string;
  roundOff: string;
  netSales: string;
  byMethod: Array<{ method: PaymentMethod; amount: string; count: number }>;
  cancelled: { count: number; amount: string };
  refunds: {
    count: number;
    amount: string;
    byMethod: Array<{ method: string; amount: string }>;
  };
  cash: {
    opening: string;
    sales: string;
    refunds: string;
    payIns: string;
    payOuts: string;
    expected: string;
    counted: string | null;
    variance: string | null;
  };
  topItems: Array<{ name: string; quantity: number; amount: string }>;
}

@Injectable()
export class PosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    private readonly coupons: CouponService,
    private readonly docs: DocumentNumberService,
    private readonly audit: AuditService,
    private readonly redis: RedisService,
    private readonly passwords: PasswordService,
    private readonly authState: AuthStateService,
    private readonly stock: StockService,
    private readonly kitchen: KitchenService,
  ) {}

  // ------------------------------------------------------------------ staff

  /** POS records point at staff_profiles. Owners and admins created before Phase 9 get one on first use. */
  async staffProfile(userId: string, branchId: string) {
    const existing = await this.prisma.staffProfile.findUnique({
      where: { userId },
    });
    if (existing) {
      if (!existing.isActive) throw AppException.forbidden("Your staff profile is inactive");
      return existing;
    }
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { type: true, fullName: true },
    });
    if (user.type === "CUSTOMER") throw AppException.forbidden("Only staff can use the counter");
    for (let i = 0; i < 5; i++) {
      const code = `EMP${Math.floor(100000 + Math.random() * 900000)}`;
      try {
        const created = await this.prisma.staffProfile.create({
          data: {
            userId,
            branchId,
            employeeCode: code,
            designation: user.type === "ADMIN" ? "Owner" : "Staff",
          },
        });
        await this.authState.invalidateUser(userId);
        return created;
      } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
          const again = await this.prisma.staffProfile.findUnique({
            where: { userId },
          });
          if (again) return again;
          continue; // employee code clash: try another
        }
        throw e;
      }
    }
    throw new Error("Could not create a staff profile");
  }

  async setPin(userId: string, pin: string, currentPassword: string) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        passwordHash: true,
        type: true,
        staffProfile: { select: { branchId: true } },
      },
    });
    if (!(await this.passwords.verify(user.passwordHash, currentPassword))) throw new AppException("INVALID_PASSWORD", "Your current password is not correct");
    if (/^(\d)\1+$/.test(pin) || "0123456789".includes(pin) || "9876543210".includes(pin)) throw new AppException("WEAK_PIN", "Choose a PIN that isn't a repeated digit or a simple sequence");
    const branchId =
      user.staffProfile?.branchId ??
      (
        await this.prisma.branch.findFirstOrThrow({
          where: { deletedAt: null },
          orderBy: { createdAt: "asc" },
        })
      ).id;
    const profile = await this.staffProfile(userId, branchId);
    // A PIN must identify one approver, or the wrong manager would be recorded against a cancellation.
    const others = await this.prisma.staffProfile.findMany({ where: { branchId, id: { not: profile.id }, posPinHash: { not: null } }, select: { posPinHash: true } });
    for (const o of others) if (await this.passwords.verify(o.posPinHash!, pin)) throw new AppException("PIN_TAKEN", "Choose a different PIN");
    await this.prisma.staffProfile.update({
      where: { id: profile.id },
      data: { posPinHash: await this.passwords.hash(pin) },
    });
    await this.audit.log({
      actorId: userId,
      action: "staff.pos_pin_set",
      entityType: "staff_profile",
      entityId: profile.id,
    });
  }

  /**
   * The person acting has the permission, or a manager standing next to them types their PIN.
   * Returns the user id of whoever authorised it. Five wrong PINs lock approvals for this cashier for 15 minutes.
   */
  async authorise(auth: AuthContext, permission: PermissionCode, branchId: string, pin: string | undefined): Promise<string> {
    if (auth.permissions.has(permission)) return auth.userId;
    if (!pin) throw new AppException("APPROVAL_REQUIRED", "A manager needs to approve this. Ask them to enter their PIN.", HttpStatus.FORBIDDEN);
    const lockKey = `pos:pin-fail:${auth.userId}`;
    const fails = Number((await this.redis.get(lockKey)) ?? 0);
    if (fails >= 5) throw AppException.tooManyRequests("Too many wrong PINs. Try again in 15 minutes.", 900);

    const managers = await this.prisma.staffProfile.findMany({
      where: {
        isActive: true,
        deletedAt: null,
        posPinHash: { not: null },
        userId: { not: auth.userId },
        user: {
          status: "ACTIVE",
          deletedAt: null,
          userRoles: {
            some: {
              OR: [{ branchId: null }, { branchId }],
              role: {
                rolePermissions: { some: { permission: { code: permission } } },
              },
            },
          },
        },
      },
      select: { userId: true, posPinHash: true },
    });
    for (const m of managers) {
      if (await this.passwords.verify(m.posPinHash, pin)) {
        await this.redis.del(lockKey);
        return m.userId;
      }
    }
    await this.redis.hit(lockKey, 900);
    throw new AppException("WRONG_PIN", "That PIN isn't a manager's PIN", HttpStatus.FORBIDDEN);
  }

  // --------------------------------------------------------------- sessions

  async currentSession(userId: string) {
    const profile = await this.prisma.staffProfile.findUnique({
      where: { userId },
    });
    if (!profile) return null;
    return this.prisma.posSession.findFirst({
      where: { openedById: profile.id, status: "OPEN" },
      include: { terminal: true },
    });
  }

  async openSession(auth: AuthContext, terminalId: string, openingCash: string) {
    const terminal = await this.prisma.posTerminal.findUnique({
      where: { id: terminalId },
    });
    if (!terminal || !terminal.isActive) throw AppException.notFound("Till");
    if (auth.branchId && auth.branchId !== terminal.branchId && !auth.roles.includes("OWNER")) throw AppException.forbidden("This till belongs to another branch");
    const profile = await this.staffProfile(auth.userId, terminal.branchId);
    try {
      const session = await this.prisma.$transaction(async (tx) => {
        const s = await tx.posSession.create({
          data: {
            branchId: terminal.branchId,
            terminalId,
            openedById: profile.id,
            openingCash: new Prisma.Decimal(openingCash),
          },
        });
        await tx.cashMovement.create({
          data: {
            sessionId: s.id,
            type: "OPENING_FLOAT",
            amount: new Prisma.Decimal(openingCash),
            performedById: auth.userId,
            reason: "Opening cash",
          },
        });
        return s;
      });
      await this.audit.log({
        actorId: auth.userId,
        action: "pos.session_open",
        entityType: "pos_session",
        entityId: session.id,
        after: { terminal: terminal.code, openingCash },
      });
      return session;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
        const mine = await this.currentSession(auth.userId);
        throw AppException.conflict("SESSION_OPEN", mine ? `You already have a shift open on ${mine.terminal.name}` : `${terminal.name} already has a shift open. Close it first.`);
      }
      throw e;
    }
  }

  async sessionFor(auth: AuthContext, sessionId: string, opts: { mustBeOpen?: boolean; mustBeMine?: boolean } = {}) {
    const session = await this.prisma.posSession.findUnique({
      where: { id: sessionId },
      include: {
        terminal: true,
        openedBy: {
          select: { userId: true, user: { select: { fullName: true } } },
        },
      },
    });
    if (!session) throw AppException.notFound("Shift");
    if (opts.mustBeOpen && session.status !== "OPEN") throw AppException.conflict("SESSION_CLOSED", "This shift is closed. Open a new shift to keep billing.");
    if (opts.mustBeMine && session.openedBy.userId !== auth.userId) throw AppException.forbidden(`This shift belongs to ${session.openedBy.user.fullName ?? "another cashier"}`);
    return session;
  }

  async cashMovement(auth: AuthContext, sessionId: string, type: "PAY_IN" | "PAY_OUT", amount: string, reason: string) {
    await this.sessionFor(auth, sessionId, { mustBeOpen: true });
    const signed = type === "PAY_OUT" ? new Prisma.Decimal(amount).negated() : new Prisma.Decimal(amount);
    if (type === "PAY_OUT") {
      const cash = await this.expectedCash(this.prisma, sessionId);
      if (cash.lessThan(amount)) throw new AppException("NOT_ENOUGH_CASH", `Only ₹${cash.toFixed(2)} should be in the drawer`);
    }
    const m = await this.prisma.cashMovement.create({
      data: {
        sessionId,
        type,
        amount: signed,
        reason,
        performedById: auth.userId,
      },
    });
    await this.audit.log({
      actorId: auth.userId,
      action: `pos.${type.toLowerCase()}`,
      entityType: "pos_session",
      entityId: sessionId,
      after: { amount, reason },
    });
    return m;
  }

  private async expectedCash(client: Prisma.TransactionClient | PrismaService, sessionId: string) {
    const agg = await client.cashMovement.aggregate({
      where: { sessionId, type: { not: "CLOSING_COUNT" } },
      _sum: { amount: true },
    });
    return agg._sum.amount ?? new Prisma.Decimal(0);
  }

  async closeSession(auth: AuthContext, sessionId: string, countedCash: string, notes: string | undefined) {
    const session = await this.sessionFor(auth, sessionId, {
      mustBeOpen: true,
    });
    if (session.openedBy.userId !== auth.userId && !auth.permissions.has("pos.cash_movement")) throw AppException.forbidden("Only the cashier on this shift or a manager can close it");
    const held = await this.prisma.posSale.count({
      where: { sessionId, status: "HELD" },
    });
    if (held) throw AppException.conflict("HELD_BILLS", `Finish or discard ${held} held bill${held === 1 ? "" : "s"} before closing the shift`);
    const closer = await this.staffProfile(auth.userId, session.branchId);
    await this.prisma.$transaction(async (tx) => {
      const expected = await this.expectedCash(tx, sessionId);
      const counted = new Prisma.Decimal(countedCash);
      const n = await tx.posSession.updateMany({
        where: { id: sessionId, status: "OPEN" },
        data: {
          status: "CLOSED",
          closedById: closer.id,
          closedAt: new Date(),
          expectedCash: expected,
          countedCash: counted,
          cashVariance: counted.minus(expected),
          notes: notes ?? null,
        },
      });
      if (n.count !== 1) throw AppException.conflict("SESSION_CLOSED", "This shift was closed a moment ago");
      await tx.cashMovement.create({
        data: {
          sessionId,
          type: "CLOSING_COUNT",
          amount: counted,
          performedById: auth.userId,
          reason: "Cash counted at close",
        },
      });
    });
    const report = await this.shiftReport(sessionId);
    await this.prisma.posSession.update({
      where: { id: sessionId },
      data: { closingSummary: toJson(report) },
    });
    await this.audit.log({
      actorId: auth.userId,
      action: "pos.session_close",
      entityType: "pos_session",
      entityId: sessionId,
      after: {
        countedCash,
        expected: report.cash.expected,
        variance: report.cash.variance,
      },
    });
    return report;
  }

  // ---------------------------------------------------------------- pricing

  async compute(auth: AuthContext, branchId: string, cart: PosCartInput, now = new Date()): Promise<PosComputation> {
    const raw = cart.items.map((l, i) => ({
      id: `L${i}`,
      productVariantId: l.variantId,
      quantity: l.quantity,
      addons: l.addons,
      cake: null,
      notes: l.notes ?? null,
    }));
    const { lines, issues } = await this.pricing.resolve(raw, branchId, now, "POS");
    if (issues.length)
      throw new AppException(
        "ITEM_UNAVAILABLE",
        issues[0]!.message,
        HttpStatus.UNPROCESSABLE_ENTITY,
        issues.map((i) => ({
          path: `items.${i.itemId.slice(1)}`,
          message: i.message,
        })),
      );

    const settings = await this.prisma.businessSettings.findFirst();
    let customer: PosComputation["customer"] = null;
    if (cart.customerId) {
      const u = await this.prisma.user.findFirst({
        where: { id: cart.customerId, type: "CUSTOMER", deletedAt: null },
        select: {
          id: true,
          fullName: true,
          phone: true,
          loyaltyBalance: true,
          status: true,
        },
      });
      if (!u) throw AppException.notFound("Customer");
      if (u.status !== "ACTIVE") throw new AppException("CUSTOMER_BLOCKED", "This customer's account is blocked");
      customer = {
        id: u.id,
        fullName: u.fullName,
        phone: u.phone,
        loyaltyBalance: u.loyaltyBalance,
      };
    }
    let coupon: PosComputation["coupon"] = null;
    let rule = null;
    if (cart.couponCode) {
      const check = await this.coupons.check(cart.couponCode, customer?.id ?? null, now, this.prisma, "POS");
      if (!check.ok) throw new AppException("COUPON_INVALID", check.message);
      coupon = { id: check.coupon.id, code: check.coupon.code };
      rule = check.rule;
    }
    if (cart.loyaltyPoints > 0 && !customer) throw new AppException("CUSTOMER_REQUIRED", "Add the customer to use their points");
    if (cart.manualDiscount && !auth.permissions.has("pos.discount")) throw new AppException("APPROVAL_REQUIRED", "You can't give discounts. Ask a manager.", HttpStatus.FORBIDDEN);

    const base = {
      pricesIncludeTax: settings?.pricesIncludeTax ?? true,
      intraState: true, // sold over the counter: place of supply is the store's own state
      coupon: rule,
      loyalty:
        customer && cart.loyaltyPoints > 0
          ? {
              points: cart.loyaltyPoints,
              pointValue: rupeesToPaise(settings?.loyaltyPointValue.toFixed(2) ?? "0"),
              balance: customer.loyaltyBalance,
            }
          : null,
    };
    let manual = 0;
    if (cart.manualDiscount) {
      if (cart.manualDiscount.type === "AMOUNT") manual = rupeesToPaise(cart.manualDiscount.value);
      else {
        const first = this.pricing.price(lines, { ...base, loyalty: null });
        manual = Math.round(((first.subtotal - first.couponDiscount) * Number(cart.manualDiscount.value)) / 100);
      }
    }
    const priced = this.pricing.price(lines, {
      ...base,
      manualDiscount: manual,
    });
    if (rule && priced.couponMessage) throw new AppException("COUPON_NOT_APPLICABLE", priced.couponMessage);
    return {
      branchId,
      lines,
      priced,
      coupon,
      customer,
      manualDiscountReason: cart.manualDiscount?.reason ?? null,
      pointsPerRupee: Number(settings?.loyaltyPointsPerRupee ?? 0),
    };
  }

  presentQuote(c: PosComputation) {
    const p = c.priced;
    const r = paiseToRupees;
    return {
      lines: c.lines.map((l, i) => {
        const pl = p.lines[i]!;
        return {
          variantId: l.variantId,
          productName: l.productName,
          variantName: l.variantName,
          quantity: l.quantity,
          unitPrice: r(l.unitPrice + l.addonsTotal),
          addons: l.addons.map((a) => ({
            name: a.name,
            quantity: a.quantity,
            unitPrice: r(a.unitPrice),
          })),
          taxRate: l.taxRatePercent,
          discount: r(pl.couponDiscount + pl.manualDiscount + pl.loyaltyDiscount),
          lineTotal: r(pl.lineTotal),
        };
      }),
      totals: {
        subtotal: r(p.subtotal),
        couponDiscount: r(p.couponDiscount),
        manualDiscount: r(p.manualDiscount),
        loyaltyDiscount: r(p.loyaltyDiscount),
        taxable: r(p.taxable),
        cgst: r(p.cgst),
        sgst: r(p.sgst),
        igst: r(p.igst),
        tax: r(p.taxTotal),
        roundOff: r(p.roundOff),
        total: r(p.grandTotal),
      },
      coupon: c.coupon?.code ?? null,
      customer: c.customer,
      loyalty: {
        redeemed: p.loyaltyPointsRedeemed,
        willEarn: c.customer ? pointsEarned(p.grandTotal, c.pointsPerRupee) : 0,
      },
    };
  }

  // ------------------------------------------------------------------ sales

  /** Hold (park) a bill or complete it with payment. Also resumes a held bill when `resumeHeldId` is given. */
  async createSale(auth: AuthContext, input: CreatePosSaleInput & { resumeHeldId?: string }, idempotencyKey: string) {
    const replay = await this.prisma.posSale.findUnique({
      where: { idempotencyKey },
      include: saleInclude,
    });
    if (replay) return replay;

    const session = await this.sessionFor(auth, input.sessionId, {
      mustBeOpen: true,
      mustBeMine: true,
    });
    const cashier = await this.staffProfile(auth.userId, session.branchId);
    let held: PosSale | null = null;
    if (input.resumeHeldId) {
      held = await this.prisma.posSale.findUnique({
        where: { id: input.resumeHeldId },
      });
      if (!held || held.branchId !== session.branchId) throw AppException.notFound("Held bill");
      if (held.status !== "HELD") throw AppException.conflict("NOT_HELD", "This bill isn't on hold any more");
    }

    const c = await this.compute(auth, session.branchId, input);
    const p = c.priced;
    const customerName = c.customer?.fullName ?? input.customerName ?? null;
    const customerPhone = c.customer?.phone ?? input.customerPhone ?? null;
    const header = {
      customerId: c.customer?.id ?? null,
      customerName,
      customerPhone,
      couponId: c.coupon?.id ?? null,
      subtotal: D(p.subtotal),
      discountTotal: D(p.couponDiscount + p.manualDiscount + p.loyaltyDiscount),
      manualDiscountReason: c.manualDiscountReason,
      taxableAmount: D(p.taxable),
      cgstTotal: D(p.cgst),
      sgstTotal: D(p.sgst),
      igstTotal: D(p.igst),
      taxTotal: D(p.taxTotal),
      roundOff: D(p.roundOff),
      grandTotal: D(p.grandTotal),
    };
    const items = c.lines.map((l, i) => {
      const pl = p.lines[i]!;
      return {
        productVariantId: l.variantId,
        productName: l.productName,
        variantName: l.variantName,
        sku: l.sku,
        hsnCode: l.hsnCode,
        catalogType: l.catalogType,
        kitchenStation: l.kitchenStation,
        quantity: new Prisma.Decimal(l.quantity),
        unitPrice: D(l.unitPrice + l.addonsTotal),
        addons: toJson(l.addons),
        lineSubtotal: D(pl.lineSubtotal),
        discountAmount: D(pl.couponDiscount + pl.manualDiscount + pl.loyaltyDiscount),
        taxRate: new Prisma.Decimal(l.taxRatePercent),
        taxableAmount: D(pl.taxable),
        cgstAmount: D(pl.cgst),
        sgstAmount: D(pl.sgst),
        igstAmount: D(pl.igst),
        lineTotal: D(pl.lineTotal),
        unitCost: l.costPrice !== null ? D(l.costPrice) : null,
      };
    });

    // ---- hold
    if (input.hold) {
      if (input.payments.length) throw new AppException("HOLD_WITH_PAYMENT", "A held bill can't take payment. Complete it instead.");
      const sale = await this.prisma.$transaction(async (tx) => {
        if (held) {
          const n = await tx.posSale.updateMany({
            where: { id: held.id, status: "HELD" },
            data: {
              ...header,
              holdLabel: input.hold!.label,
              sessionId: session.id,
              cashierId: cashier.id,
            },
          });
          if (n.count !== 1) throw AppException.conflict("NOT_HELD", "This bill isn't on hold any more");
          await tx.posSaleItem.deleteMany({ where: { posSaleId: held.id } });
          await tx.posSaleItem.createMany({
            data: items.map((it) => ({ ...it, posSaleId: held!.id })),
          });
          return held.id;
        }
        const created = await tx.posSale.create({
          data: {
            ...header,
            branchId: session.branchId,
            sessionId: session.id,
            cashierId: cashier.id,
            status: "HELD",
            holdLabel: input.hold!.label,
            idempotencyKey,
            items: { create: items },
          },
        });
        return created.id;
      });
      return this.prisma.posSale.findUniqueOrThrow({
        where: { id: sale },
        include: saleInclude,
      });
    }

    // ---- complete: check the tenders
    const total = p.grandTotal;
    const tenders = input.payments.map((t) => ({
      ...t,
      paise: rupeesToPaise(t.amount),
    }));
    const cashIn = tenders.filter((t) => t.method === "CASH").reduce((s, t) => s + t.paise, 0);
    const otherIn = tenders.filter((t) => t.method !== "CASH").reduce((s, t) => s + t.paise, 0);
    const tendered = cashIn + otherIn;
    if (tendered < total) throw new AppException("PAYMENT_SHORT", `₹${paiseToRupees(total - tendered)} still to pay`);
    if (otherIn > total) throw new AppException("PAYMENT_OVER", "Card and UPI payments can't be more than the bill. Give change only for cash.");
    const change = tendered - total;
    if (change > cashIn) throw new AppException("PAYMENT_OVER", "Change can only be given from cash");

    const saleId = await this.prisma.$transaction(async (tx) => {
      const billNumber = await this.docs.next(tx, session.branchId, "POS_BILL");
      const now = new Date();
      const earned = c.customer ? pointsEarned(total, c.pointsPerRupee) : 0;
      const data = {
        ...header,
        billNumber,
        status: "COMPLETED" as const,
        sessionId: session.id,
        cashierId: cashier.id,
        holdLabel: null,
        amountTendered: D(tendered),
        changeReturned: D(change),
        loyaltyPointsEarned: earned,
        completedAt: now,
      };
      let id: string;
      if (held) {
        const n = await tx.posSale.updateMany({
          where: { id: held.id, status: "HELD" },
          data: { ...data, idempotencyKey },
        });
        if (n.count !== 1) throw AppException.conflict("NOT_HELD", "This bill isn't on hold any more");
        await tx.posSaleItem.deleteMany({ where: { posSaleId: held.id } });
        await tx.posSaleItem.createMany({
          data: items.map((it) => ({ ...it, posSaleId: held!.id })),
        });
        id = held.id;
      } else {
        id = (
          await tx.posSale.create({
            data: {
              ...data,
              branchId: session.branchId,
              idempotencyKey,
              items: { create: items },
            },
          })
        ).id;
      }

      await this.takeStock(tx, id, session.branchId, auth.userId);
      await this.kitchen.createForPosSale(tx, id);

      if (tenders.length)
        await tx.posPayment.createMany({
          data: tenders.map((t) => ({
            posSaleId: id,
            method: t.method,
            amount: D(t.paise),
            reference: t.reference ?? null,
          })),
        });
      if (cashIn - change !== 0)
        await tx.cashMovement.create({
          data: {
            sessionId: session.id,
            type: "CASH_SALE",
            amount: D(cashIn - change),
            posSaleId: id,
            performedById: auth.userId,
          },
        });

      const branch = await tx.branch.findUniqueOrThrow({
        where: { id: session.branchId },
        select: { stateCode: true },
      });
      await tx.invoice.create({
        data: {
          branchId: session.branchId,
          invoiceNumber: billNumber,
          type: "POS_SALE",
          posSaleId: id,
          customerName,
          placeOfSupply: branch.stateCode,
          taxableAmount: D(p.taxable),
          cgstAmount: D(p.cgst),
          sgstAmount: D(p.sgst),
          igstAmount: D(p.igst),
          totalAmount: D(total),
        },
      });

      if (c.coupon) {
        const n = await tx.$executeRaw`UPDATE coupons SET used_count = used_count + 1 WHERE id = ${c.coupon.id} AND (usage_limit_total IS NULL OR used_count < usage_limit_total)`;
        if (n !== 1) throw new AppException("COUPON_EXHAUSTED", "This coupon has just been fully used");
        await tx.couponUsage.create({
          data: {
            couponId: c.coupon.id,
            userId: c.customer?.id ?? null,
            posSaleId: id,
            discountAmount: D(p.couponDiscount),
          },
        });
      }
      if (c.customer && p.loyaltyPointsRedeemed > 0) {
        const rows = await tx.$queryRaw<{ loyalty_balance: number }[]>`
          UPDATE users SET loyalty_balance = loyalty_balance - ${p.loyaltyPointsRedeemed} OUTPUT inserted.loyalty_balance WHERE id = ${c.customer.id} AND loyalty_balance >= ${p.loyaltyPointsRedeemed}`;
        if (!rows[0]) throw new AppException("LOYALTY_BALANCE", "The customer no longer has enough points");
        await tx.loyaltyTransaction.create({
          data: {
            userId: c.customer.id,
            type: "REDEEM",
            points: -p.loyaltyPointsRedeemed,
            balanceAfter: rows[0].loyalty_balance,
            referenceType: "POS_SALE",
            referenceId: id,
            note: `Used on bill ${billNumber}`,
          },
        });
      }
      if (c.customer && earned > 0) {
        const rows = await tx.$queryRaw<{ loyalty_balance: number }[]>`UPDATE users SET loyalty_balance = loyalty_balance + ${earned} OUTPUT inserted.loyalty_balance WHERE id = ${c.customer.id}`;
        await tx.loyaltyTransaction.create({
          data: {
            userId: c.customer.id,
            type: "EARN",
            points: earned,
            balanceAfter: rows[0]!.loyalty_balance,
            referenceType: "POS_SALE",
            referenceId: id,
            note: `Earned on bill ${billNumber}`,
          },
        });
      }
      for (const l of c.lines)
        await tx.product.update({
          where: { id: l.productId },
          data: { totalSold: { increment: l.quantity } },
        });
      return id;
    });

    const sale = await this.prisma.posSale.findUniqueOrThrow({
      where: { id: saleId },
      include: saleInclude,
    });
    await this.audit.log({
      actorId: auth.userId,
      action: "pos.sale",
      entityType: "pos_sale",
      entityId: saleId,
      after: {
        billNumber: sale.billNumber,
        total: sale.grandTotal.toFixed(2),
        payments: input.payments,
        manualDiscount: input.manualDiscount ?? null,
      },
    });
    if (sale.status === "COMPLETED") this.kitchen.changed(sale.branchId, "pos.sale");
    return sale;
  }

  async discardHeld(auth: AuthContext, saleId: string) {
    const sale = await this.prisma.posSale.findUnique({
      where: { id: saleId },
    });
    if (!sale) throw AppException.notFound("Held bill");
    const n = await this.prisma.posSale.updateMany({
      where: { id: saleId, status: "HELD" },
      data: {
        status: "CANCELLED",
        cancelledAt: new Date(),
        cancelReason: "Held bill discarded",
      },
    });
    if (n.count !== 1) throw AppException.conflict("NOT_HELD", "This bill isn't on hold any more");
    await this.audit.log({
      actorId: auth.userId,
      action: "pos.held_discard",
      entityType: "pos_sale",
      entityId: saleId,
    });
  }

  /** Void a completed bill during the same shift: all money back, points and coupon undone. */
  async cancelSale(auth: AuthContext, saleId: string, reason: string, approverPin: string | undefined) {
    const sale = await this.prisma.posSale.findUnique({
      where: { id: saleId },
      include: { payments: true, session: true },
    });
    if (!sale) throw AppException.notFound("Bill");
    if (sale.status !== "COMPLETED") throw AppException.conflict("NOT_CANCELLABLE", sale.status === "HELD" ? "Discard a held bill instead" : "This bill is already cancelled or refunded");
    if (sale.session.status !== "OPEN") throw AppException.conflict("SHIFT_CLOSED", "That shift is closed. Use a return (refund) instead.");
    if (P(sale.amountRefunded) > 0) throw AppException.conflict("PARTLY_REFUNDED", "Part of this bill was refunded. Return the remaining items instead.");
    const approverId = await this.authorise(auth, "pos.cancel_bill", sale.branchId, approverPin);

    await this.prisma.$transaction(async (tx) => {
      const n = await tx.posSale.updateMany({
        where: { id: saleId, status: "COMPLETED", amountRefunded: 0 },
        data: {
          status: "CANCELLED",
          cancelledAt: new Date(),
          cancelReason: reason,
          cancelAuthorizedById: approverId,
        },
      });
      if (n.count !== 1) throw AppException.conflict("NOT_CANCELLABLE", "This bill changed a moment ago");
      const cashNet = P(sale.amountTendered) - P(sale.changeReturned) - sale.payments.filter((x) => x.method !== "CASH").reduce((s, x) => s + P(x.amount), 0);
      if (cashNet > 0)
        await tx.cashMovement.create({
          data: {
            sessionId: sale.sessionId,
            type: "CASH_REFUND",
            amount: D(-cashNet),
            posSaleId: saleId,
            performedById: auth.userId,
            reason: `Bill ${sale.billNumber} cancelled`,
          },
        });
      for (const pay of sale.payments.filter((x) => x.method !== "CASH")) {
        await tx.refund.create({
          data: {
            posSaleId: saleId,
            amount: pay.amount,
            reason: `Bill cancelled: ${reason}`,
            status: "COMPLETED",
            method: pay.method,
            requestedById: auth.userId,
            approvedById: approverId,
            processedAt: new Date(),
          },
        });
      }
      await this.undoLoyaltyAndCoupon(tx, sale, 1);
      const items = await tx.posSaleItem.findMany({
        where: { posSaleId: saleId },
        select: { id: true, productVariantId: true, quantity: true },
      });
      // The goods never left the counter: put them back into the batches they came from.
      for (const it of items) await this.stock.reverse(tx, "POS_SALE_ITEM", it.id, "SALE_RETURN", "POS_CANCEL", auth.userId, `Bill ${sale.billNumber} cancelled`);
      await this.kitchen.cancelFor(tx, { posSaleId: saleId });
      for (const it of items)
        await tx.product.updateMany({
          where: { variants: { some: { id: it.productVariantId } } },
          data: { totalSold: { decrement: Math.round(Number(it.quantity)) } },
        });
    });
    await this.audit.log({
      actorId: auth.userId,
      action: "pos.sale_cancel",
      entityType: "pos_sale",
      entityId: saleId,
      after: { reason, approvedBy: approverId },
    });
    this.kitchen.changed(sale.branchId, "pos.cancel");
    return this.prisma.posSale.findUniqueOrThrow({
      where: { id: saleId },
      include: saleInclude,
    });
  }

  /** Take tracked items off the shelf (first expiry first). Refuses the bill if the system shows too little stock. */
  private async takeStock(tx: Prisma.TransactionClient, saleId: string, branchId: string, by: string) {
    const lines = await tx.posSaleItem.findMany({ where: { posSaleId: saleId }, include: { productVariant: { select: { trackStock: true, inventoryItem: { select: { id: true } } } } } });
    for (const l of lines) {
      if (!l.productVariant?.trackStock) continue;
      const itemId = l.productVariant.inventoryItem?.id;
      if (!itemId) throw new AppException("INSUFFICIENT_STOCK", `${l.productName} is out of stock`);
      await this.stock.remove(tx, { branchId, inventoryItemId: itemId, quantity: l.quantity, type: "SALE_POS", referenceType: "POS_SALE_ITEM", referenceId: l.id, keyBase: `SALE_POS:${l.id}`, performedById: by });
    }
  }

  /** Returned goods that can be sold again go back on the shelf (without a batch: staff decide they are fine). */
  private async restock(tx: Prisma.TransactionClient, branchId: string, refundId: string, lines: Array<{ posSaleItemId: string; quantity: number }>, by: string, billNumber: string | null) {
    for (const l of lines) {
      const item = await tx.posSaleItem.findUniqueOrThrow({ where: { id: l.posSaleItemId }, include: { productVariant: { select: { trackStock: true, inventoryItem: { select: { id: true, averageCost: true } } } } } });
      const inv = item.productVariant?.trackStock ? item.productVariant.inventoryItem : null;
      if (!inv) continue;
      await this.stock.add(tx, { branchId, inventoryItemId: inv.id, quantity: l.quantity, type: "SALE_RETURN", referenceType: "POS_REFUND", referenceId: refundId, idempotencyKey: `POS_RETURN:${refundId}:${l.posSaleItemId}`, reason: `Returned on ${billNumber ?? "bill"}`, performedById: by });
    }
  }

  /** Points earned are taken back in proportion; points the customer used are given back in proportion; a full undo releases the coupon. */
  private async undoLoyaltyAndCoupon(tx: Prisma.TransactionClient, sale: PosSale, share: number) {
    if (sale.customerId) {
      const earnedBack = Math.floor(sale.loyaltyPointsEarned * share);
      const redeem = await tx.loyaltyTransaction.findFirst({
        where: {
          userId: sale.customerId,
          type: "REDEEM",
          referenceType: "POS_SALE",
          referenceId: sale.id,
        },
      });
      const usedBack = redeem ? Math.floor(-redeem.points * share) : 0;
      const delta = usedBack - earnedBack;
      if (delta !== 0) {
        // Never below zero: if they already spent the points they earned, take what is there.
        const rows = await tx.$queryRaw<{ loyalty_balance: number }[]>`
          UPDATE users SET loyalty_balance = CASE WHEN loyalty_balance + ${delta} > 0 THEN loyalty_balance + ${delta} ELSE 0 END OUTPUT inserted.loyalty_balance WHERE id = ${sale.customerId}`;
        await tx.loyaltyTransaction.create({
          data: {
            userId: sale.customerId,
            type: "ADJUST",
            points: delta,
            balanceAfter: rows[0]!.loyalty_balance,
            referenceType: "POS_SALE",
            referenceId: sale.id,
            note: share >= 1 ? `Bill ${sale.billNumber} cancelled` : `Items returned from bill ${sale.billNumber}`,
          },
        });
      }
    }
    if (share >= 1 && sale.couponId) {
      await tx.couponUsage.deleteMany({ where: { posSaleId: sale.id } });
      await tx.$executeRaw`UPDATE coupons SET used_count = CASE WHEN used_count > 0 THEN used_count - 1 ELSE 0 END WHERE id = ${sale.couponId}`;
    }
  }

  /** Return some or all items. The refund is what those lines actually cost after discounts. Cash goes out of the refunder's open shift. */
  async refundItems(
    auth: AuthContext,
    saleId: string,
    body: {
      items: Array<{ itemId: string; quantity: number }>;
      method: PaymentMethod;
      reason: string;
      approverPin?: string;
      restock?: boolean;
    },
  ) {
    const sale = await this.prisma.posSale.findUnique({
      where: { id: saleId },
      include: { items: true, refunds: true, payments: true },
    });
    if (!sale) throw AppException.notFound("Bill");
    if (sale.status !== "COMPLETED") throw AppException.conflict("NOT_REFUNDABLE", sale.status === "REFUNDED" ? "Everything on this bill has been refunded" : "Only completed bills can be refunded");
    const approverId = await this.authorise(auth, "pos.refund", sale.branchId, body.approverPin);

    const returned = new Map<string, number>();
    for (const r of sale.refunds)
      for (const it of fromJson<Array<{
        posSaleItemId: string;
        quantity: number;
      }>>(r.items, []))
        returned.set(it.posSaleItemId, (returned.get(it.posSaleItemId) ?? 0) + it.quantity);
    const lines: Array<{
      posSaleItemId: string;
      quantity: number;
      amount: number;
      taxable: number;
      cgst: number;
      sgst: number;
      igst: number;
    }> = [];
    for (const req of body.items) {
      const item = sale.items.find((i) => i.id === req.itemId);
      if (!item) throw AppException.validation([{ path: "items", message: "That item isn't on this bill" }]);
      const sold = Math.round(Number(item.quantity));
      const left = sold - (returned.get(item.id) ?? 0);
      if (req.quantity > left) throw new AppException("RETURN_TOO_MANY", left ? `Only ${left} × ${item.productName} can still be returned` : `${item.productName} was already returned`);
      const part = (v: Prisma.Decimal) => Math.round((P(v) * req.quantity) / sold);
      lines.push({
        posSaleItemId: item.id,
        quantity: req.quantity,
        amount: part(item.lineTotal),
        taxable: part(item.taxableAmount),
        cgst: part(item.cgstAmount),
        sgst: part(item.sgstAmount),
        igst: part(item.igstAmount),
      });
    }
    const grand = P(sale.grandTotal);
    const already = P(sale.amountRefunded);
    // Last return of everything: pay back exactly what is left (absorbs round-off).
    const everything = sale.items.every((i) => Math.round(Number(i.quantity)) === (returned.get(i.id) ?? 0) + (lines.find((l) => l.posSaleItemId === i.id)?.quantity ?? 0));
    let amount = lines.reduce((s, l) => s + l.amount, 0);
    if (everything) amount = grand - already;
    amount = Math.min(amount, grand - already);
    if (amount <= 0) throw new AppException("NOTHING_TO_REFUND", "Nothing left to refund on this bill");

    const paidBy = (m: PaymentMethod) => sale.payments.filter((x) => x.method === m).reduce((s, x) => s + P(x.amount), 0) - (m === "CASH" ? P(sale.changeReturned) : 0);
    if (body.method !== "CASH") {
      const refundedBy = sale.refunds.filter((r) => r.method === body.method).reduce((s, r) => s + P(r.amount), 0);
      if (amount > paidBy(body.method) - refundedBy) throw new AppException("REFUND_METHOD", `This bill wasn't paid that much by ${body.method.toLowerCase()}. Refund in cash instead.`);
    }
    let cashSession: string | null = null;
    if (body.method === "CASH") {
      const mine = await this.currentSession(auth.userId);
      if (!mine) throw new AppException("NO_SHIFT", "Open a shift to pay cash back");
      cashSession = mine.id;
      const inDrawer = await this.expectedCash(this.prisma, mine.id);
      if (P(inDrawer) < amount) throw new AppException("NOT_ENOUGH_CASH", `Only ₹${inDrawer.toFixed(2)} should be in the drawer`);
    }

    const refund = await this.prisma.$transaction(async (tx) => {
      const n = await tx.$executeRaw`
        UPDATE pos_sales SET amount_refunded = amount_refunded + ${D(amount)},
          status = CASE WHEN amount_refunded + ${D(amount)} >= grand_total THEN 'REFUNDED' ELSE status END, updated_at = SYSUTCDATETIME()
        WHERE id = ${saleId} AND status = 'COMPLETED' AND amount_refunded = ${sale.amountRefunded}`;
      if (n !== 1) throw AppException.conflict("STALE_SALE", "This bill changed a moment ago. Please try again.");
      const cn = await this.docs.next(tx, sale.branchId, "CREDIT_NOTE");
      const sum = (f: (l: (typeof lines)[number]) => number) => lines.reduce((s, l) => s + f(l), 0);
      const branch = await tx.branch.findUniqueOrThrow({
        where: { id: sale.branchId },
        select: { stateCode: true },
      });
      await tx.invoice.create({
        data: {
          branchId: sale.branchId,
          invoiceNumber: cn,
          type: "CREDIT_NOTE",
          posSaleId: saleId,
          customerName: sale.customerName,
          placeOfSupply: branch.stateCode,
          taxableAmount: D(sum((l) => l.taxable)),
          cgstAmount: D(sum((l) => l.cgst)),
          sgstAmount: D(sum((l) => l.sgst)),
          igstAmount: D(sum((l) => l.igst)),
          totalAmount: D(amount),
        },
      });
      const r = await tx.refund.create({
        data: {
          posSaleId: saleId,
          amount: D(amount),
          reason: body.reason,
          status: "COMPLETED",
          method: body.method,
          requestedById: auth.userId,
          approvedById: approverId,
          processedAt: new Date(),
          creditNoteNumber: cn,
          items: toJson(
            lines.map((l) => ({
              posSaleItemId: l.posSaleItemId,
              quantity: l.quantity,
              amount: paiseToRupees(l.amount),
            })),
          ),
        },
      });
      if (cashSession)
        await tx.cashMovement.create({
          data: {
            sessionId: cashSession,
            type: "CASH_REFUND",
            amount: D(-amount),
            posSaleId: saleId,
            performedById: auth.userId,
            reason: `Return on ${sale.billNumber}`,
          },
        });
      await this.undoLoyaltyAndCoupon(tx, sale, amount / grand);
      if (body.restock) await this.restock(tx, sale.branchId, r.id, lines, auth.userId, sale.billNumber);
      for (const l of lines) {
        const item = sale.items.find((i) => i.id === l.posSaleItemId)!;
        await tx.product.updateMany({
          where: { variants: { some: { id: item.productVariantId } } },
          data: { totalSold: { decrement: l.quantity } },
        });
      }
      return r;
    });
    await this.audit.log({
      actorId: auth.userId,
      action: "pos.refund",
      entityType: "pos_sale",
      entityId: saleId,
      after: {
        amount: paiseToRupees(amount),
        method: body.method,
        approvedBy: approverId,
        items: lines,
      },
    });
    return {
      refund,
      sale: await this.prisma.posSale.findUniqueOrThrow({
        where: { id: saleId },
        include: saleInclude,
      }),
    };
  }

  // ---------------------------------------------------------------- reports

  async shiftReport(sessionId: string): Promise<ShiftReport> {
    const s = await this.prisma.posSession.findUniqueOrThrow({
      where: { id: sessionId },
      include: {
        terminal: true,
        openedBy: { select: { user: { select: { fullName: true } } } },
      },
    });
    const r = await this.aggregate({ sessionId });
    const moves = await this.prisma.cashMovement.groupBy({
      by: ["type"],
      where: { sessionId },
      _sum: { amount: true },
    });
    const m = (t: string) => moves.find((x) => x.type === t)?._sum.amount ?? new Prisma.Decimal(0);
    const expected = m("OPENING_FLOAT").plus(m("CASH_SALE")).plus(m("PAY_IN")).plus(m("PAY_OUT")).plus(m("CASH_REFUND"));
    return {
      sessionId,
      terminal: s.terminal.name,
      cashier: s.openedBy.user.fullName,
      openedAt: s.openedAt,
      closedAt: s.closedAt,
      status: s.status as PosSessionStatus,
      ...r,
      cash: {
        opening: m("OPENING_FLOAT").toFixed(2),
        sales: m("CASH_SALE").toFixed(2),
        refunds: m("CASH_REFUND").abs().toFixed(2),
        payIns: m("PAY_IN").toFixed(2),
        payOuts: m("PAY_OUT").abs().toFixed(2),
        expected: (s.expectedCash ?? expected).toFixed(2),
        counted: s.countedCash?.toFixed(2) ?? null,
        variance: s.cashVariance?.toFixed(2) ?? null,
      },
    };
  }

  /** Totals over completed (and later refunded) bills. Refunds are reported separately and subtracted from net sales. */
  async aggregate(where: { sessionId?: string; branchId?: string; from?: Date; to?: Date }) {
    const saleWhere: Prisma.PosSaleWhereInput = {
      ...(where.sessionId ? { sessionId: where.sessionId } : {}),
      ...(where.branchId ? { branchId: where.branchId } : {}),
      ...(where.from ? { completedAt: { gte: where.from, lt: where.to } } : {}),
    };
    const done = {
      ...saleWhere,
      status: {
        in: ["COMPLETED", "REFUNDED"] as Array<"COMPLETED" | "REFUNDED">,
      },
    };
    const [sums, held, cancelled, payments, refunds, items] = await Promise.all([
      this.prisma.posSale.aggregate({
        where: done,
        _count: true,
        _sum: {
          subtotal: true,
          discountTotal: true,
          taxableAmount: true,
          cgstTotal: true,
          sgstTotal: true,
          igstTotal: true,
          roundOff: true,
          grandTotal: true,
          changeReturned: true,
        },
      }),
      this.prisma.posSale.count({
        where: {
          ...(where.sessionId ? { sessionId: where.sessionId } : {}),
          ...(where.branchId ? { branchId: where.branchId } : {}),
          status: "HELD",
        },
      }),
      this.prisma.posSale.aggregate({
        where: {
          ...saleWhere,
          ...(where.from
            ? {
                completedAt: undefined,
                cancelledAt: { gte: where.from, lt: where.to },
              }
            : {}),
          status: "CANCELLED",
          billNumber: { not: null },
        },
        _count: true,
        _sum: { grandTotal: true },
      }),
      this.prisma.posPayment.groupBy({
        by: ["method"],
        where: { posSale: done },
        _sum: { amount: true },
        _count: true,
      }),
      this.prisma.refund.groupBy({
        by: ["method"],
        where: {
          posSale: {
            ...saleWhere,
            ...(where.from ? { completedAt: undefined } : {}),
          },
          ...(where.from ? { createdAt: { gte: where.from, lt: where.to } } : {}),
          reason: { not: { startsWith: "Bill cancelled" } },
        },
        _sum: { amount: true },
        _count: true,
      }),
      this.prisma.posSaleItem.groupBy({
        by: ["productName"],
        where: { posSale: done },
        _sum: { quantity: true, lineTotal: true },
        orderBy: { _sum: { lineTotal: "desc" } },
        take: 10,
      }),
    ]);
    const z = new Prisma.Decimal(0);
    const change = sums._sum.changeReturned ?? z;
    const refundTotal = refunds.reduce((s, x) => s.plus(x._sum.amount ?? z), z);
    return {
      bills: sums._count,
      held,
      gross: (sums._sum.subtotal ?? z).toFixed(2),
      discounts: (sums._sum.discountTotal ?? z).toFixed(2),
      taxable: (sums._sum.taxableAmount ?? z).toFixed(2),
      cgst: (sums._sum.cgstTotal ?? z).toFixed(2),
      sgst: (sums._sum.sgstTotal ?? z).toFixed(2),
      igst: (sums._sum.igstTotal ?? z).toFixed(2),
      roundOff: (sums._sum.roundOff ?? z).toFixed(2),
      netSales: (sums._sum.grandTotal ?? z).minus(refundTotal).toFixed(2),
      byMethod: payments
        .map((x) => ({
          method: x.method as PaymentMethod,
          amount: (x._sum.amount ?? z).minus(x.method === "CASH" ? change : 0).toFixed(2),
          count: x._count,
        }))
        .sort((a, b) => Number(b.amount) - Number(a.amount)),
      cancelled: {
        count: cancelled._count,
        amount: (cancelled._sum.grandTotal ?? z).toFixed(2),
      },
      refunds: {
        count: refunds.reduce((s, x) => s + x._count, 0),
        amount: refundTotal.toFixed(2),
        byMethod: refunds.map((x) => ({
          method: x.method ?? "OTHER",
          amount: (x._sum.amount ?? z).toFixed(2),
        })),
      },
      topItems: items.map((i) => ({
        name: i.productName,
        quantity: Number(i._sum.quantity ?? 0),
        amount: (i._sum.lineTotal ?? z).toFixed(2),
      })),
    };
  }
}

export function presentSale(s: SaleRow) {
  return {
    id: s.id,
    billNumber: s.billNumber,
    status: s.status,
    holdLabel: s.holdLabel,
    sessionId: s.sessionId,
    terminal: s.session.terminal.name,
    cashier: s.cashier.user.fullName,
    customer: s.customerId || s.customerName || s.customerPhone ? { id: s.customerId, name: s.customerName, phone: s.customerPhone } : null,
    coupon: s.coupon?.code ?? null,
    manualDiscountReason: s.manualDiscountReason,
    items: s.items.map((i) => ({
      id: i.id,
      variantId: i.productVariantId,
      productName: i.productName,
      variantName: i.variantName,
      sku: i.sku,
      quantity: Number(i.quantity),
      unitPrice: i.unitPrice.toFixed(2),
      addons: fromJson<
        Array<{
          addonId: string;
          name: string;
          unitPrice: number;
          quantity: number;
        }>
      >(i.addons, []).map((a) => ({
        addonId: a.addonId,
        name: a.name,
        quantity: a.quantity,
        unitPrice: paiseToRupees(a.unitPrice),
      })),
      taxRate: Number(i.taxRate),
      discount: i.discountAmount.toFixed(2),
      lineTotal: i.lineTotal.toFixed(2),
    })),
    totals: {
      subtotal: s.subtotal.toFixed(2),
      discount: s.discountTotal.toFixed(2),
      taxable: s.taxableAmount.toFixed(2),
      cgst: s.cgstTotal.toFixed(2),
      sgst: s.sgstTotal.toFixed(2),
      igst: s.igstTotal.toFixed(2),
      tax: s.taxTotal.toFixed(2),
      roundOff: s.roundOff.toFixed(2),
      total: s.grandTotal.toFixed(2),
      tendered: s.amountTendered.toFixed(2),
      change: s.changeReturned.toFixed(2),
      refunded: s.amountRefunded.toFixed(2),
    },
    payments: s.payments.map((p) => ({
      method: p.method,
      amount: p.amount.toFixed(2),
      reference: p.reference,
    })),
    refunds: s.refunds.map((r) => ({
      id: r.id,
      amount: r.amount.toFixed(2),
      method: r.method,
      reason: r.reason,
      creditNoteNumber: r.creditNoteNumber,
      items: fromJson<Array<{ posSaleItemId: string; quantity: number; amount: string }>>(r.items, []).map((i) => ({ itemId: i.posSaleItemId, quantity: i.quantity, amount: i.amount })),
      createdAt: r.createdAt,
    })),
    loyaltyPointsEarned: s.loyaltyPointsEarned,
    cancelReason: s.cancelReason,
    createdAt: s.createdAt,
    completedAt: s.completedAt,
    cancelledAt: s.cancelledAt,
  };
}
