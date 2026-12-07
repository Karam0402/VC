import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { Banner, CakeOption, Prisma } from "@erp/database";
import { PERMISSIONS } from "@erp/shared-types";
import { bannerSchema, cakeOptionSchema, updateBannerSchema, updateCakeOptionSchema } from "@erp/validation";
import { z } from "zod";
import type { AuthContext } from "../auth/auth-context";
import { AuditService } from "../common/audit.service";
import { CurrentUser, Public, RequirePermissions } from "../common/decorators";
import { AppException } from "../common/errors";
import { PrismaService } from "../common/prisma.service";
import { ApiZodBody, ApiZodQuery } from "../common/zod-swagger";
import { ZodPipe } from "../common/zod.pipe";
import { CatalogCacheService } from "./catalog-cache.service";
import { presentListItem, productListInclude } from "./product.presenter";

export function presentCakeOption(o: CakeOption) {
  return {
    id: o.id,
    type: o.type,
    name: o.name,
    value: o.value,
    weightKg: o.weightKg?.toFixed(2) ?? null,
    priceAdjustment: o.priceAdjustment.toFixed(2),
    pricePerKg: o.pricePerKg?.toFixed(2) ?? null,
    imageUrl: o.imageUrl,
    isActive: o.isActive,
    displayOrder: o.displayOrder,
  };
}

function presentBanner(b: Banner) {
  return {
    id: b.id,
    title: b.title,
    subtitle: b.subtitle,
    imageUrl: b.imageUrl,
    mobileImageUrl: b.mobileImageUrl,
    placement: b.placement,
    linkType: b.linkType,
    linkValue: b.linkValue,
    startsAt: b.startsAt,
    endsAt: b.endsAt,
    displayOrder: b.displayOrder,
    isActive: b.isActive,
  };
}

function liveBannerWhere(now: Date): Prisma.BannerWhereInput {
  return {
    isActive: true,
    AND: [{ OR: [{ startsAt: null }, { startsAt: { lte: now } }] }, { OR: [{ endsAt: null }, { endsAt: { gt: now } }] }],
  };
}

const NEW_ARRIVAL_DAYS = 30;
const SECTION_SIZE = 10;

@ApiTags("catalogue")
@Public()
@Controller()
export class PublicMerchandisingController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CatalogCacheService,
  ) {}

  @Get("cake-options")
  async cakeOptions() {
    const data = await this.cache.wrap("cake-options", 300, async () => {
      const options = await this.prisma.cakeOption.findMany({ where: { isActive: true }, orderBy: [{ type: "asc" }, { displayOrder: "asc" }] });
      const grouped: Record<string, ReturnType<typeof presentCakeOption>[]> = {};
      for (const o of options) (grouped[o.type] ??= []).push(presentCakeOption(o));
      return grouped;
    });
    return { data };
  }

  @Get("banners")
  @ApiZodQuery(z.object({ placement: z.enum(["HOME_HERO", "HOME_STRIP", "CATEGORY", "FESTIVAL"]).optional() }))
  async banners(@Query("placement") placement?: string) {
    const valid = ["HOME_HERO", "HOME_STRIP", "CATEGORY", "FESTIVAL"].includes(placement ?? "") ? (placement as Banner["placement"]) : undefined;
    const rows = await this.prisma.banner.findMany({
      where: { ...liveBannerWhere(new Date()), ...(valid ? { placement: valid } : {}) },
      orderBy: { displayOrder: "asc" },
    });
    return { data: rows.map(presentBanner) };
  }

  /**
   * Home screen in one request: banners, categories and product rails.
   * Cached for 2 minutes (banners have start/end times) and busted on any catalogue edit.
   */
  @Get("home")
  async home() {
    const data = await this.cache.wrap("home", 120, async () => {
      const now = new Date();
      const visible: Prisma.ProductWhereInput = {
        deletedAt: null,
        isActive: true,
        availableOnline: true,
        category: { isActive: true, deletedAt: null },
        variants: { some: { isActive: true, deletedAt: null } },
      };
      const rail = (where: Prisma.ProductWhereInput, orderBy: Prisma.ProductOrderByWithRelationInput[]) =>
        this.prisma.product.findMany({ where: { ...visible, ...where }, orderBy, take: SECTION_SIZE, include: productListInclude }).then((r) => r.map(presentListItem));

      const [banners, categories, featured, bestSellers, popular, newArrivals, recommended, offers] = await Promise.all([
        this.prisma.banner.findMany({ where: liveBannerWhere(now), orderBy: { displayOrder: "asc" } }),
        this.prisma.category.findMany({
          where: { deletedAt: null, isActive: true, parentId: null, showOnHome: true },
          orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
          select: { id: true, name: true, slug: true, catalogType: true, imageUrl: true },
        }),
        rail({ isFeatured: true }, [{ displayOrder: "asc" }, { totalSold: "desc" }]),
        rail({ totalSold: { gt: 0 } }, [{ totalSold: "desc" }]),
        rail({ ratingCount: { gt: 0 } }, [{ ratingAverage: "desc" }, { ratingCount: "desc" }]),
        rail({ createdAt: { gte: new Date(now.getTime() - NEW_ARRIVAL_DAYS * 86_400_000) } }, [{ createdAt: "desc" }]),
        rail({ isRecommended: true }, [{ displayOrder: "asc" }, { totalSold: "desc" }]),
        this.prisma.coupon.findMany({
          where: { deletedAt: null, isActive: true, isPublic: true, validOnline: true, startsAt: { lte: now }, expiresAt: { gt: now } },
          orderBy: { expiresAt: "asc" },
          take: SECTION_SIZE,
          select: { code: true, title: true, description: true, discountType: true, discountValue: true, maxDiscount: true, minOrderValue: true, expiresAt: true },
        }),
      ]);
      const live = banners.map(presentBanner);
      return {
        banners: {
          hero: live.filter((b) => b.placement === "HOME_HERO"),
          strip: live.filter((b) => b.placement === "HOME_STRIP"),
          festival: live.filter((b) => b.placement === "FESTIVAL"),
        },
        categories: {
          food: categories.filter((c) => c.catalogType === "FOOD"),
          bakery: categories.filter((c) => c.catalogType === "BAKERY"),
        },
        featured,
        bestSellers,
        popular,
        newArrivals,
        recommended,
        festivalOffers: offers.map((c) => ({
          ...c,
          discountValue: c.discountValue.toFixed(2),
          maxDiscount: c.maxDiscount?.toFixed(2) ?? null,
          minOrderValue: c.minOrderValue.toFixed(2),
        })),
      };
    });
    return { data };
  }
}

@ApiTags("admin: catalogue")
@Controller("admin")
export class AdminMerchandisingController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CatalogCacheService,
    private readonly audit: AuditService,
  ) {}

  // -------------------------------------------------------------- cake options

  @Get("cake-options")
  @RequirePermissions(PERMISSIONS.PRODUCTS_VIEW)
  async listCakeOptions() {
    const rows = await this.prisma.cakeOption.findMany({ orderBy: [{ type: "asc" }, { displayOrder: "asc" }] });
    return { data: rows.map(presentCakeOption) };
  }

  @Post("cake-options")
  @RequirePermissions(PERMISSIONS.CAKE_OPTIONS_MANAGE)
  @ApiZodBody(cakeOptionSchema)
  async createCakeOption(@CurrentUser() auth: AuthContext, @Body(new ZodPipe(cakeOptionSchema)) body: z.infer<typeof cakeOptionSchema>) {
    if (body.type === "WEIGHT" && !body.weightKg) throw AppException.validation([{ path: "weightKg", message: "Weight options need weightKg" }]);
    const option = await this.prisma.cakeOption.create({ data: body });
    await this.cache.bust();
    await this.audit.log({ actorId: auth.userId, action: "cake_option.create", entityType: "cake_option", entityId: option.id, after: body });
    return { data: presentCakeOption(option) };
  }

  @Patch("cake-options/:id")
  @RequirePermissions(PERMISSIONS.CAKE_OPTIONS_MANAGE)
  @ApiZodBody(updateCakeOptionSchema)
  async updateCakeOption(
    @CurrentUser() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodPipe(updateCakeOptionSchema)) body: z.infer<typeof updateCakeOptionSchema>,
  ) {
    const before = await this.prisma.cakeOption.findUnique({ where: { id } });
    if (!before) throw AppException.notFound("Cake option");
    const option = await this.prisma.cakeOption.update({ where: { id }, data: body });
    await this.cache.bust();
    await this.audit.log({ actorId: auth.userId, action: "cake_option.update", entityType: "cake_option", entityId: id, before: presentCakeOption(before), after: body });
    return { data: presentCakeOption(option) };
  }

  /** Options are referenced by past cake orders only as snapshots, so deactivating is enough. */
  @Delete("cake-options/:id")
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions(PERMISSIONS.CAKE_OPTIONS_MANAGE)
  async deleteCakeOption(@Param("id", ParseUUIDPipe) id: string) {
    const updated = await this.prisma.cakeOption.updateMany({ where: { id }, data: { isActive: false } });
    if (updated.count !== 1) throw AppException.notFound("Cake option");
    await this.cache.bust();
  }

  // ------------------------------------------------------------------- banners

  @Get("banners")
  @RequirePermissions(PERMISSIONS.BANNERS_MANAGE)
  async listBanners() {
    const rows = await this.prisma.banner.findMany({ orderBy: [{ placement: "asc" }, { displayOrder: "asc" }] });
    return { data: rows.map(presentBanner) };
  }

  @Post("banners")
  @RequirePermissions(PERMISSIONS.BANNERS_MANAGE)
  @ApiZodBody(bannerSchema)
  async createBanner(@CurrentUser() auth: AuthContext, @Body(new ZodPipe(bannerSchema)) body: z.infer<typeof bannerSchema>) {
    const banner = await this.prisma.banner.create({
      data: { ...body, startsAt: body.startsAt ? new Date(body.startsAt) : null, endsAt: body.endsAt ? new Date(body.endsAt) : null },
    });
    await this.cache.bust();
    await this.audit.log({ actorId: auth.userId, action: "banner.create", entityType: "banner", entityId: banner.id, after: body });
    return { data: presentBanner(banner) };
  }

  @Patch("banners/:id")
  @RequirePermissions(PERMISSIONS.BANNERS_MANAGE)
  @ApiZodBody(updateBannerSchema)
  async updateBanner(@Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(updateBannerSchema)) body: z.infer<typeof updateBannerSchema>) {
    const before = await this.prisma.banner.findUnique({ where: { id } });
    if (!before) throw AppException.notFound("Banner");
    const startsAt = body.startsAt === undefined ? before.startsAt : body.startsAt ? new Date(body.startsAt) : null;
    const endsAt = body.endsAt === undefined ? before.endsAt : body.endsAt ? new Date(body.endsAt) : null;
    if (startsAt && endsAt && startsAt >= endsAt) throw AppException.validation([{ path: "endsAt", message: "End must be after start" }]);
    const banner = await this.prisma.banner.update({ where: { id }, data: { ...body, startsAt, endsAt } });
    await this.cache.bust();
    return { data: presentBanner(banner) };
  }

  @Delete("banners/:id")
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions(PERMISSIONS.BANNERS_MANAGE)
  async deleteBanner(@Param("id", ParseUUIDPipe) id: string) {
    await this.prisma.banner.delete({ where: { id } });
    await this.cache.bust();
  }
}
