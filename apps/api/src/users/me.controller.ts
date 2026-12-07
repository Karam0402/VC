import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { addressSchema, type AddressInput, updateAddressSchema, updateProfileSchema, type UpdateProfileInput } from "@erp/validation";
import { toPublicUser } from "../auth/auth.service";
import type { AuthContext } from "../auth/auth-context";
import { CurrentUser } from "../common/decorators";
import { AppException } from "../common/errors";
import { PrismaService } from "../common/prisma.service";
import { ZodPipe } from "../common/zod.pipe";
import { ApiZodBody } from "../common/zod-swagger";

const MAX_ADDRESSES = 20;

/** The signed-in user's own profile and saved addresses (customers and staff). */
@ApiTags("me")
@Controller("me")
export class MeController {
  constructor(private readonly prisma: PrismaService) {}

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
