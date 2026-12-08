import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Put, Query } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { deviceTokenSchema, pagination } from "@erp/validation";
import { z } from "zod";
import type { AuthContext } from "../auth/auth-context";
import { CurrentUser, UserTypes } from "../common/decorators";
import { AppException } from "../common/errors";
import { pageMeta } from "../common/format";
import { PrismaService } from "../common/prisma.service";
import { RedisService } from "../common/redis";
import { ApiZodBody, ApiZodQuery } from "../common/zod-swagger";
import { ZodPipe } from "../common/zod.pipe";
import { presentListItem, productListInclude } from "../catalog/product.presenter";

export const RECENT_LIMIT = 20;
export const recentKey = (userId: string) => `recent:${userId}`;

/** Record a product view (newest first, max 20, kept 90 days). */
export async function recordRecentlyViewed(redis: RedisService, userId: string, productId: string): Promise<void> {
  const key = recentKey(userId);
  await redis.multi().lrem(key, 0, productId).lpush(key, productId).ltrim(key, 0, RECENT_LIMIT - 1).expire(key, 90 * 86_400).exec();
}

const visibleProduct = { deletedAt: null, isActive: true, availableOnline: true } as const;

@ApiTags("me")
@Controller("me")
export class MeExtrasController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  // ------------------------------------------------------------------ wishlist

  @Get("wishlist")
  @UserTypes("CUSTOMER")
  async wishlist(@CurrentUser() auth: AuthContext) {
    const rows = await this.prisma.wishlistItem.findMany({
      where: { userId: auth.userId, product: visibleProduct },
      orderBy: { createdAt: "desc" },
      include: { product: { include: productListInclude } },
    });
    return { data: rows.map((r) => ({ ...presentListItem(r.product), addedAt: r.createdAt })) };
  }

  @Put("wishlist/:productId")
  @UserTypes("CUSTOMER")
  @HttpCode(HttpStatus.NO_CONTENT)
  async addToWishlist(@CurrentUser() auth: AuthContext, @Param("productId", ParseUUIDPipe) productId: string) {
    const product = await this.prisma.product.findFirst({ where: { id: productId, ...visibleProduct }, select: { id: true } });
    if (!product) throw AppException.notFound("Product");
    const count = await this.prisma.wishlistItem.count({ where: { userId: auth.userId } });
    if (count >= 200) throw new AppException("WISHLIST_LIMIT", "Your wishlist is full (200 items)");
    await this.prisma.wishlistItem.upsert({
      where: { userId_productId: { userId: auth.userId, productId } },
      create: { userId: auth.userId, productId },
      update: {},
    });
  }

  @Delete("wishlist/:productId")
  @UserTypes("CUSTOMER")
  @HttpCode(HttpStatus.NO_CONTENT)
  async removeFromWishlist(@CurrentUser() auth: AuthContext, @Param("productId", ParseUUIDPipe) productId: string) {
    await this.prisma.wishlistItem.deleteMany({ where: { userId: auth.userId, productId } });
  }

  // ----------------------------------------------------------- recently viewed

  @Get("recently-viewed")
  @UserTypes("CUSTOMER")
  async recentlyViewed(@CurrentUser() auth: AuthContext) {
    const ids = await this.redis.lrange(recentKey(auth.userId), 0, RECENT_LIMIT - 1);
    if (!ids.length) return { data: [] };
    const rows = await this.prisma.product.findMany({ where: { id: { in: ids }, ...visibleProduct }, include: productListInclude });
    const byId = new Map(rows.map((r) => [r.id, r]));
    return { data: ids.map((id) => byId.get(id)).filter((r) => r !== undefined).map(presentListItem) };
  }

  @Delete("recently-viewed")
  @UserTypes("CUSTOMER")
  @HttpCode(HttpStatus.NO_CONTENT)
  async clearRecentlyViewed(@CurrentUser() auth: AuthContext) {
    await this.redis.del(recentKey(auth.userId));
  }

  // ------------------------------------------------------- loyalty & referrals

  @Get("loyalty")
  @UserTypes("CUSTOMER")
  @ApiZodQuery(pagination)
  async loyalty(@CurrentUser() auth: AuthContext, @Query(new ZodPipe(pagination)) q: z.infer<typeof pagination>) {
    const where = { userId: auth.userId };
    const [user, rows, total] = await this.prisma.$transaction([
      this.prisma.user.findUniqueOrThrow({ where: { id: auth.userId }, select: { loyaltyBalance: true } }),
      this.prisma.loyaltyTransaction.findMany({ where, orderBy: { createdAt: "desc" }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      this.prisma.loyaltyTransaction.count({ where }),
    ]);
    return { data: { balance: user.loyaltyBalance, transactions: rows }, meta: pageMeta(q.page, q.pageSize, total) };
  }

  @Get("referral")
  @UserTypes("CUSTOMER")
  async referral(@CurrentUser() auth: AuthContext) {
    const [user, settings, referred] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({ where: { id: auth.userId }, select: { referralCode: true } }),
      this.prisma.businessSettings.findFirst({ select: { referralBonusPoints: true } }),
      this.prisma.user.findMany({
        where: { referredById: auth.userId },
        select: { fullName: true, createdAt: true, _count: { select: { orders: { where: { status: "DELIVERED" } } } } },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
    ]);
    const earned = await this.prisma.loyaltyTransaction.aggregate({ where: { userId: auth.userId, type: "REFERRAL_BONUS" }, _sum: { points: true } });
    return {
      data: {
        code: user.referralCode,
        bonusPoints: settings?.referralBonusPoints ?? 0,
        pointsEarned: earned._sum.points ?? 0,
        friends: referred.map((r) => ({ name: r.fullName?.split(" ")[0] ?? "Friend", joinedAt: r.createdAt, hasOrdered: r._count.orders > 0 })),
      },
    };
  }

  // -------------------------------------------------------------- push tokens

  @Post("devices")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiZodBody(deviceTokenSchema)
  async registerDevice(@CurrentUser() auth: AuthContext, @Body(new ZodPipe(deviceTokenSchema)) body: z.infer<typeof deviceTokenSchema>) {
    // A token belongs to one device; if another account signed in on it, move it.
    await this.prisma.deviceToken.upsert({
      where: { token: body.token },
      create: { userId: auth.userId, token: body.token, platform: body.platform },
      update: { userId: auth.userId, platform: body.platform, lastSeenAt: new Date() },
    });
  }

  @Delete("devices/:token")
  @HttpCode(HttpStatus.NO_CONTENT)
  async removeDevice(@CurrentUser() auth: AuthContext, @Param("token") token: string) {
    await this.prisma.deviceToken.deleteMany({ where: { token, userId: auth.userId } });
  }
}
