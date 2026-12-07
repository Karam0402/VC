import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import { addressSchema, type AddressInput, updateAddressSchema, updateProfileSchema, type UpdateProfileInput } from "@erp/validation";
import { toPublicUser } from "../auth/auth.service";
import { TokenService } from "../auth/token.service";
import { AuditService } from "../common/audit.service";
import type { AuthContext } from "../auth/auth-context";
import { CurrentUser } from "../common/decorators";
import { AppException } from "../common/errors";
import { PrismaService } from "../common/prisma.service";
import { ZodPipe } from "../common/zod.pipe";
import { ApiZodBody } from "../common/zod-swagger";

const MAX_ADDRESSES = 20;
const deleteAccountSchema = z.object({ confirm: z.literal("DELETE", { error: "Type DELETE to confirm" }) });

/** The signed-in user's own profile and saved addresses (customers and staff). */
@ApiTags("me")
@Controller("me")
export class MeController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: TokenService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Delete my account (required by Google Play and the App Store, and the DPDP Act). Personal
   * details are erased and every session is signed out. Orders and bills stay, without the
   * person's contact details, because GST law requires invoices to be kept for 6 years.
   * Staff accounts are closed by a manager instead.
   */
  @Delete()
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteAccount(@CurrentUser() auth: AuthContext, @Body(new ZodPipe(deleteAccountSchema)) _body: { confirm: "DELETE" }) {
    if (auth.type !== "CUSTOMER") throw AppException.forbidden("Staff accounts are closed by a manager in Staff.", "STAFF_ACCOUNT");
    const userId = auth.userId;
    await this.prisma.$transaction(async (tx) => {
      const usedAddresses = new Set((await tx.order.findMany({ where: { customerId: userId, addressId: { not: null } }, select: { addressId: true }, distinct: ["addressId"] })).map((o) => o.addressId!));
      await tx.customerAddress.deleteMany({ where: { userId, id: { notIn: [...usedAddresses] } } });
      // Addresses on past orders keep the row (the order points at it) but lose the person's details.
      await tx.customerAddress.updateMany({ where: { userId }, data: { recipientName: "Deleted", phone: "+910000000000", addressLine2: null, landmark: null, latitude: null, longitude: null, googlePlaceId: null, isDefault: false, deletedAt: new Date() } });
      await tx.deviceToken.deleteMany({ where: { userId } });
      await tx.wishlistItem.deleteMany({ where: { userId } });
      await tx.cart.deleteMany({ where: { userId } });
      await tx.authIdentity.deleteMany({ where: { userId } });
      await tx.passwordResetToken.deleteMany({ where: { userId } });
      await tx.notification.deleteMany({ where: { userId } });
      await tx.user.update({
        where: { id: userId },
        data: { fullName: null, email: null, emailVerifiedAt: null, phone: null, phoneVerifiedAt: null, passwordHash: null, avatarUrl: null, dateOfBirth: null, anniversaryDate: null, referralCode: null, adminNotes: null, promoOptIn: false, deletedAt: new Date() },
      });
    });
    await this.tokens.revokeAll(userId);
    await this.audit.log({ actorId: userId, action: "me.delete_account", entityType: "user", entityId: userId });
  }

  @Get()
  async profile(@CurrentUser() auth: AuthContext) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: auth.userId } });
    return {
      data: {
        ...toPublicUser(user),
        dateOfBirth: user.dateOfBirth,
        anniversaryDate: user.anniversaryDate,
        loyaltyBalance: user.loyaltyBalance,
      },
    };
  }

  @Patch()
  @ApiZodBody(updateProfileSchema)
  async update(@CurrentUser() auth: AuthContext, @Body(new ZodPipe(updateProfileSchema)) body: UpdateProfileInput) {
    const current = await this.prisma.user.findUniqueOrThrow({ where: { id: auth.userId } });
    const emailChanged = body.email !== undefined && body.email !== current.email;
    const user = await this.prisma.user.update({
      where: { id: auth.userId },
      data: {
        fullName: body.fullName,
        avatarUrl: body.avatarUrl,
        dateOfBirth: body.dateOfBirth === undefined ? undefined : body.dateOfBirth ? new Date(body.dateOfBirth) : null,
        anniversaryDate:
          body.anniversaryDate === undefined ? undefined : body.anniversaryDate ? new Date(body.anniversaryDate) : null,
        promoOptIn: body.promoOptIn,
        ...(emailChanged ? { email: body.email, emailVerifiedAt: null } : {}),
      },
    });
    return { data: toPublicUser(user) };
  }

  @Get("addresses")
  async addresses(@CurrentUser() auth: AuthContext) {
    const data = await this.prisma.customerAddress.findMany({
      where: { userId: auth.userId, deletedAt: null },
      orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
    });
    return { data };
  }

  @Post("addresses")
  @ApiZodBody(addressSchema)
  async addAddress(@CurrentUser() auth: AuthContext, @Body(new ZodPipe(addressSchema)) body: AddressInput) {
    const data = await this.prisma.$transaction(async (tx) => {
      const count = await tx.customerAddress.count({ where: { userId: auth.userId, deletedAt: null } });
      if (count >= MAX_ADDRESSES) throw new AppException("ADDRESS_LIMIT", `You can save up to ${MAX_ADDRESSES} addresses`);
      const makeDefault = body.isDefault || count === 0;
      if (makeDefault) {
        await tx.customerAddress.updateMany({ where: { userId: auth.userId, isDefault: true }, data: { isDefault: false } });
      }
      return tx.customerAddress.create({ data: { ...body, userId: auth.userId, isDefault: makeDefault } });
    });
    return { data };
  }

  @Patch("addresses/:id")
  @ApiZodBody(updateAddressSchema)
  async updateAddress(
    @CurrentUser() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodPipe(updateAddressSchema)) body: Partial<AddressInput>,
  ) {
    const data = await this.prisma.$transaction(async (tx) => {
      await this.ownAddress(tx, auth.userId, id);
      if (body.isDefault) {
        await tx.customerAddress.updateMany({ where: { userId: auth.userId, isDefault: true }, data: { isDefault: false } });
      }
      return tx.customerAddress.update({ where: { id }, data: { ...body, isDefault: body.isDefault || undefined } });
    });
    return { data };
  }

  @Post("addresses/:id/default")
  @HttpCode(HttpStatus.OK)
  async makeDefault(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string) {
    const data = await this.prisma.$transaction(async (tx) => {
      await this.ownAddress(tx, auth.userId, id);
      await tx.customerAddress.updateMany({ where: { userId: auth.userId, isDefault: true }, data: { isDefault: false } });
      return tx.customerAddress.update({ where: { id }, data: { isDefault: true } });
    });
    return { data };
  }

  @Delete("addresses/:id")
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteAddress(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string) {
    await this.prisma.$transaction(async (tx) => {
      const address = await this.ownAddress(tx, auth.userId, id);
      // Soft delete: past orders keep their snapshot, but the FK stays valid.
      await tx.customerAddress.update({ where: { id }, data: { deletedAt: new Date(), isDefault: false } });
      if (address.isDefault) {
        const next = await tx.customerAddress.findFirst({
          where: { userId: auth.userId, deletedAt: null },
          orderBy: { createdAt: "desc" },
        });
        if (next) await tx.customerAddress.update({ where: { id: next.id }, data: { isDefault: true } });
      }
    });
  }

  private async ownAddress(tx: Pick<PrismaService, "customerAddress">, userId: string, id: string) {
    const address = await tx.customerAddress.findFirst({ where: { id, userId, deletedAt: null } });
    if (!address) throw AppException.notFound("Address"); // also hides other users' addresses
    return address;
  }
}
