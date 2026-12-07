import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Prisma } from "@erp/database";
import { gstStateCode, INDIAN_STATES, PERMISSIONS } from "@erp/shared-types";
import { branchSchema, businessSettingsSchema, holidaySchema, type BranchInput, type BusinessSettingsInput } from "@erp/validation";
import type { z } from "zod";
import type { AuthContext } from "../auth/auth-context";
import { AuditService } from "../common/audit.service";
import { CurrentUser, RequirePermissions } from "../common/decorators";
import { AppException } from "../common/errors";
import { PrismaService } from "../common/prisma.service";
import { ApiZodBody } from "../common/zod-swagger";
import { ZodPipe } from "../common/zod.pipe";
import { istDate } from "../commerce/time";

function presentSettings(s: Prisma.BusinessSettingsGetPayload<object>) {
  const payment = (s.paymentConfig ?? {}) as { cod?: boolean; online?: boolean };
  const invoice = (s.invoiceConfig ?? {}) as { footerNote?: string; termsText?: string };
  return {
    businessName: s.businessName,
    legalName: s.legalName,
    logoUrl: s.logoUrl,
    gstin: s.gstin,
    pan: s.pan,
    fssaiLicenseNo: s.fssaiLicenseNo,
    contactPhone: s.contactPhone,
    contactEmail: s.contactEmail,
    whatsappNumber: s.whatsappNumber,
    pricesIncludeTax: s.pricesIncludeTax,
    loyaltyPointsPerRupee: s.loyaltyPointsPerRupee.toString(),
    loyaltyPointValue: s.loyaltyPointValue.toString(),
    referralBonusPoints: s.referralBonusPoints,
    paymentConfig: { cod: payment.cod !== false, online: payment.online !== false },
    invoiceConfig: { footerNote: invoice.footerNote ?? "", termsText: invoice.termsText ?? "" },
    updatedAt: s.updatedAt,
  };
}

function presentBranch(b: Prisma.BranchGetPayload<object>) {
  return {
    id: b.id,
    code: b.code,
    name: b.name,
    addressLine1: b.addressLine1,
    addressLine2: b.addressLine2,
    city: b.city,
    state: b.state,
    stateCode: b.stateCode,
    pincode: b.pincode,
    phone: b.phone,
    gstin: b.gstin,
    isActive: b.isActive,
    // A placeholder state means every order is billed as IGST: the dashboard nags until it's set.
    needsSetup: !gstStateCode(b.state) || b.latitude === null,
  };
}

/** Business-wide settings (legal details, tax mode, loyalty, payment methods) and branch details. */
@ApiTags("admin: settings")
@Controller("admin")
export class AdminSettingsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  @Get("settings")
  @RequirePermissions(PERMISSIONS.SETTINGS_VIEW)
  async get() {
    const s = await this.prisma.businessSettings.findFirst();
    if (!s) throw AppException.notFound("Business settings");
    return { data: presentSettings(s) };
  }

  @Patch("settings")
  @RequirePermissions(PERMISSIONS.SETTINGS_MANAGE)
  @ApiZodBody(businessSettingsSchema)
  async update(@CurrentUser() auth: AuthContext, @Body(new ZodPipe(businessSettingsSchema)) body: BusinessSettingsInput) {
    const s = await this.prisma.businessSettings.findFirst();
    if (!s) throw AppException.notFound("Business settings");
    const { paymentConfig, invoiceConfig, loyaltyPointsPerRupee, loyaltyPointValue, ...rest } = body;
    const updated = await this.prisma.businessSettings.update({
      where: { id: s.id },
      data: {
        ...rest,
        ...(loyaltyPointsPerRupee !== undefined ? { loyaltyPointsPerRupee: new Prisma.Decimal(loyaltyPointsPerRupee) } : {}),
        ...(loyaltyPointValue !== undefined ? { loyaltyPointValue: new Prisma.Decimal(loyaltyPointValue) } : {}),
        ...(paymentConfig ? { paymentConfig: { ...(s.paymentConfig as object), ...paymentConfig } } : {}),
        ...(invoiceConfig ? { invoiceConfig: { ...(s.invoiceConfig as object), ...invoiceConfig } } : {}),
      },
    });
    await this.audit.log({ actorId: auth.userId, action: "settings.update", entityType: "business_settings", entityId: s.id, before: presentSettings(s), after: presentSettings(updated) });
    return { data: presentSettings(updated) };
  }

  @Get("branches")
  @RequirePermissions(PERMISSIONS.SETTINGS_VIEW)
  async branches() {
    const rows = await this.prisma.branch.findMany({ where: { deletedAt: null }, orderBy: { createdAt: "asc" } });
    return { data: rows.map(presentBranch), meta: { states: INDIAN_STATES.map((s) => s.name) } };
  }

  @Patch("branches/:id")
  @RequirePermissions(PERMISSIONS.SETTINGS_MANAGE)
  @ApiZodBody(branchSchema)
  async updateBranch(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(branchSchema)) body: BranchInput) {
    const before = await this.prisma.branch.findFirst({ where: { id, deletedAt: null } });
    if (!before) throw AppException.notFound("Branch");
    const data: Prisma.BranchUpdateInput = { ...body };
    if (body.state !== undefined) {
      const code = gstStateCode(body.state);
      if (!code) throw AppException.validation([{ path: "state", message: "Choose a state from the list" }]);
      data.state = INDIAN_STATES.find((s) => s.code === code)!.name;
      data.stateCode = code;
    }
    const gst = body.gstin ?? (body.gstin === undefined ? before.gstin : null);
    const stateCode = (data.stateCode as string | undefined) ?? before.stateCode;
    if (gst && gst.slice(0, 2) !== stateCode) throw AppException.validation([{ path: "gstin", message: `This GSTIN is for state code ${gst.slice(0, 2)}, but the branch is in state ${stateCode}` }]);
    const b = await this.prisma.branch.update({ where: { id }, data });
    await this.audit.log({ actorId: auth.userId, branchId: id, action: "branch.update", entityType: "branch", entityId: id, before: presentBranch(before), after: presentBranch(b) });
    return { data: presentBranch(b) };
  }

  @Get("branches/:id/holidays")
  @RequirePermissions(PERMISSIONS.SETTINGS_VIEW)
  async holidays(@Param("id", ParseUUIDPipe) id: string) {
    const rows = await this.prisma.branchHoliday.findMany({ where: { branchId: id, date: { gte: new Date(`${istDate()}T00:00:00Z`) } }, orderBy: { date: "asc" } });
    return { data: rows.map((h) => ({ id: h.id, date: h.date.toISOString().slice(0, 10), reason: h.reason, acceptPreorders: h.acceptPreorders })) };
  }

  @Post("branches/:id/holidays")
  @RequirePermissions(PERMISSIONS.SETTINGS_MANAGE)
  @ApiZodBody(holidaySchema)
  async addHoliday(@Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(holidaySchema)) body: z.infer<typeof holidaySchema>) {
    if (body.date < istDate()) throw AppException.validation([{ path: "date", message: "Choose today or a later date" }]);
    const date = new Date(`${body.date}T00:00:00Z`);
    await this.prisma.branchHoliday.upsert({ where: { branchId_date: { branchId: id, date } }, create: { branchId: id, date, reason: body.reason ?? null, acceptPreorders: body.acceptPreorders }, update: { reason: body.reason ?? null, acceptPreorders: body.acceptPreorders } });
    return this.holidays(id);
  }

  @Delete("branches/:id/holidays/:holidayId")
  @RequirePermissions(PERMISSIONS.SETTINGS_MANAGE)
  async removeHoliday(@Param("id", ParseUUIDPipe) id: string, @Param("holidayId", ParseUUIDPipe) holidayId: string) {
    await this.prisma.branchHoliday.deleteMany({ where: { id: holidayId, branchId: id } });
    return this.holidays(id);
  }

  @Get("tax-rates")
  @RequirePermissions(PERMISSIONS.PRODUCTS_VIEW)
  async taxRates() {
    const rows = await this.prisma.taxRate.findMany({ where: { isActive: true }, orderBy: { rate: "asc" } });
    return { data: rows.map((r) => ({ id: r.id, name: r.name, rate: r.rate.toString() })) };
  }
}
