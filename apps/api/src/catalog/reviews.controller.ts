import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { fromJson, Prisma, toJson } from "@erp/database";
import { PERMISSIONS } from "@erp/shared-types";
import { createReviewSchema, moderateReviewSchema, pagination } from "@erp/validation";
import { z } from "zod";
import type { AuthContext } from "../auth/auth-context";
import { AuditService } from "../common/audit.service";
import { CurrentUser, Public, RequirePermissions, UserTypes } from "../common/decorators";
import { AppException } from "../common/errors";
import { pageMeta } from "../common/format";
import { PrismaService } from "../common/prisma.service";
import { ApiZodBody, ApiZodQuery } from "../common/zod-swagger";
import { ZodPipe } from "../common/zod.pipe";
import { CatalogCacheService } from "./catalog-cache.service";

const adminReviewQuery = pagination.extend({ status: z.enum(["PENDING", "APPROVED", "REJECTED"]).optional(), productId: z.uuid().optional() });

/** Recompute the product's cached rating from approved reviews, inside the caller's transaction. */
async function refreshRating(tx: Prisma.TransactionClient, productId: string) {
  const agg = await tx.customerReview.aggregate({
    where: { productId, status: "APPROVED", deletedAt: null },
    _avg: { rating: true },
    _count: { _all: true },
  });
  await tx.product.update({
    where: { id: productId },
    data: { ratingAverage: new Prisma.Decimal(agg._avg.rating ?? 0).toDecimalPlaces(2), ratingCount: agg._count._all },
  });
}

function presentReview(r: { id: string; rating: number; title: string | null; comment: string | null; imageUrls: unknown; adminReply: string | null; createdAt: Date; user: { fullName: string | null } }) {
  // Show first name and initial only, e.g. "Asha V."
  const parts = (r.user.fullName ?? "Customer").trim().split(/\s+/);
  const name = parts.length > 1 ? `${parts[0]} ${parts.at(-1)![0]}.` : parts[0];
  return { id: r.id, rating: r.rating, title: r.title, comment: r.comment, imageUrls: fromJson<string[]>(r.imageUrls, []), adminReply: r.adminReply, createdAt: r.createdAt, customerName: name, verifiedPurchase: true };
}

@ApiTags("catalogue")
@Controller("products/:productId/reviews")
export class ProductReviewsController {
  constructor(private readonly prisma: PrismaService) {}

  @Public()
  @Get()
  @ApiZodQuery(pagination)
  async list(@Param("productId", ParseUUIDPipe) productId: string, @Query(new ZodPipe(pagination)) q: z.infer<typeof pagination>) {
    const where: Prisma.CustomerReviewWhereInput = { productId, status: "APPROVED", deletedAt: null };
    const [rows, total, dist] = await this.prisma.$transaction([
      this.prisma.customerReview.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: { user: { select: { fullName: true } } },
      }),
      this.prisma.customerReview.count({ where }),
      this.prisma.customerReview.groupBy({ by: ["rating"], where, _count: { rating: true }, orderBy: { rating: "desc" } }),
    ]);
    const counts = dist as Array<{ rating: number; _count: { rating: number } }>;
    const distribution = Object.fromEntries([5, 4, 3, 2, 1].map((star) => [star, counts.find((d) => d.rating === star)?._count.rating ?? 0]));
    return { data: rows.map(presentReview), meta: { ...pageMeta(q.page, q.pageSize, total), distribution } };
  }

  /** Only a customer who received this product (delivered order) can review it, once per order line. */
  @Post()
  @UserTypes("CUSTOMER")
  @ApiZodBody(createReviewSchema)
  async create(
    @CurrentUser() auth: AuthContext,
    @Param("productId", ParseUUIDPipe) productId: string,
    @Body(new ZodPipe(createReviewSchema)) body: z.infer<typeof createReviewSchema>,
  ) {
    const item = await this.prisma.orderItem.findFirst({
      where: { id: body.orderItemId, order: { customerId: auth.userId }, productVariant: { productId } },
      include: { order: { select: { status: true } }, review: { select: { id: true } } },
    });
    if (!item) throw AppException.notFound("Order item");
    if (item.order.status !== "DELIVERED") throw new AppException("ORDER_NOT_DELIVERED", "You can review a product after it is delivered");
    if (item.review) throw AppException.conflict("ALREADY_REVIEWED", "You already reviewed this item");
    const review = await this.prisma.customerReview.create({
      data: { userId: auth.userId, productId, orderItemId: item.id, rating: body.rating, title: body.title ?? null, comment: body.comment ?? null, imageUrls: toJson(body.imageUrls ?? []) },
    });
    return { data: { id: review.id, status: review.status } };
  }
}

@ApiTags("admin: catalogue")
@Controller("admin/reviews")
@RequirePermissions(PERMISSIONS.REVIEWS_MODERATE)
export class AdminReviewsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CatalogCacheService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @ApiZodQuery(adminReviewQuery)
  async list(@Query(new ZodPipe(adminReviewQuery)) q: z.infer<typeof adminReviewQuery>) {
    const where: Prisma.CustomerReviewWhereInput = { deletedAt: null, ...(q.status ? { status: q.status } : {}), ...(q.productId ? { productId: q.productId } : {}) };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.customerReview.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: { user: { select: { id: true, fullName: true, phone: true } }, product: { select: { id: true, name: true, slug: true } } },
      }),
      this.prisma.customerReview.count({ where }),
    ]);
    return { data: rows, meta: pageMeta(q.page, q.pageSize, total) };
  }

  @Patch(":id")
  @ApiZodBody(moderateReviewSchema)
  async moderate(
    @CurrentUser() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodPipe(moderateReviewSchema)) body: z.infer<typeof moderateReviewSchema>,
  ) {
    const review = await this.prisma.customerReview.findFirst({ where: { id, deletedAt: null } });
    if (!review) throw AppException.notFound("Review");
    const updated = await this.prisma.$transaction(async (tx) => {
      const r = await tx.customerReview.update({ where: { id }, data: body });
      if (body.status && body.status !== review.status) await refreshRating(tx, review.productId);
      await this.audit.log({ actorId: auth.userId, action: "review.moderate", entityType: "customer_review", entityId: id, before: { status: review.status }, after: body }, tx);
      return r;
    });
    await this.cache.bust();
    return { data: updated };
  }
}
