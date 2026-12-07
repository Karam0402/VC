import { Injectable } from "@nestjs/common";
import type { Coupon, Prisma } from "@erp/database";
import { rupeesToPaise, type PricingCoupon } from "@erp/shared-types";
import { PrismaService } from "../common/prisma.service";

export type CouponCheck =
  | { ok: true; coupon: Coupon; rule: PricingCoupon }
  | { ok: false; message: string };

@Injectable()
export class CouponService {
  constructor(private readonly prisma: PrismaService) {}

  /** Can this customer use this code on an online order right now? (Minimum order is checked by the pricing engine.) */
  async check(
    code: string,
    userId: string | null,
    now = new Date(),
    client: Prisma.TransactionClient | PrismaService = this.prisma,
    channel: "ONLINE" | "POS" = "ONLINE",
  ): Promise<CouponCheck> {
    const coupon = await client.coupon.findFirst({
      where: { code, deletedAt: null },
      include: { products: true, categories: true },
    });
    if (
      !coupon ||
      !coupon.isActive ||
      !(channel === "POS" ? coupon.validInPos : coupon.validOnline)
    )
      return {
        ok: false,
        message:
          channel === "POS" && coupon?.isActive
            ? "This coupon can't be used at the counter"
            : "This coupon code isn't valid",
      };
    if (coupon.startsAt > now)
      return { ok: false, message: "This coupon isn't active yet" };
    if (coupon.expiresAt <= now)
      return { ok: false, message: "This coupon has expired" };
    if (
      coupon.usageLimitTotal !== null &&
      coupon.usedCount >= coupon.usageLimitTotal
    )
      return { ok: false, message: "This coupon has been fully used" };
    if (userId) {
      if (coupon.usageLimitPerUser !== null) {
        const used = await client.couponUsage.count({
          where: { couponId: coupon.id, userId },
        });
        if (used >= coupon.usageLimitPerUser)
          return { ok: false, message: "You've already used this coupon" };
      }
      if (coupon.firstOrderOnly) {
        const orders =
          (await client.order.count({
            where: { customerId: userId, status: { not: "CANCELLED" } },
          })) +
          (await client.posSale.count({
            where: {
              customerId: userId,
              status: { in: ["COMPLETED", "REFUNDED"] },
            },
          }));
        if (orders > 0)
          return {
            ok: false,
            message: "This coupon is for your first order only",
          };
      }
    }
    const rule: PricingCoupon = {
      code: coupon.code,
      scope: coupon.scope,
      productIds: coupon.products.map((x) => x.productId),
      categoryIds: coupon.categories.map((x) => x.categoryId),
      discountType: coupon.discountType,
      discountValue:
        coupon.discountType === "FIXED"
          ? rupeesToPaise(coupon.discountValue.toFixed(2))
          : Number(coupon.discountValue),
      maxDiscount: coupon.maxDiscount
        ? rupeesToPaise(coupon.maxDiscount.toFixed(2))
        : null,
      minOrderValue: rupeesToPaise(coupon.minOrderValue.toFixed(2)),
    };
    return { ok: true, coupon, rule };
  }
}
