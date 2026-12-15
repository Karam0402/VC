import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Prisma, toJson } from "@erp/database";
import { PERMISSIONS } from "@erp/shared-types";
import {
  addonSchema,
  adminProductQuerySchema,
  type AdminProductQuery,
  availabilitySchema,
  type AvailabilityInput,
  createProductSchema,
  type CreateProductInput,
  imageSchema,
  type ImageInput,
  productQuerySchema,
  type ProductQuery,
  toggleSchema,
  updateAddonSchema,
  updateImageSchema,
  updateProductSchema,
  type UpdateProductInput,
  updateVariantSchema,
  variantSchema,
  type VariantInput,
} from "@erp/validation";
import { z } from "zod";
import type { AuthContext } from "../auth/auth-context";
import { AuditService } from "../common/audit.service";
import { CurrentUser, Public, RequirePermissions } from "../common/decorators";
import { AppException } from "../common/errors";
import { tombstone } from "../common/format";
import { StockService } from "../inventory/stock.service";
import { PrismaService } from "../common/prisma.service";
import { ApiZodBody, ApiZodQuery } from "../common/zod-swagger";
import { ZodPipe } from "../common/zod.pipe";
import { CatalogCacheService } from "./catalog-cache.service";
import { MediaService } from "./media.service";
import { presentDetail, productDetailInclude } from "./product.presenter";
import { ProductsService } from "./products.service";
import { RedisService } from "../common/redis";
import { recordRecentlyViewed } from "../users/me-extras.controller";

const branchQuery = z.object({ branch: z.string().trim().toUpperCase().max(16).optional() });

@ApiTags("catalogue")
@Public()
@Controller("products")
export class PublicProductsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly products: ProductsService,
    private readonly redis: RedisService,
  ) {}

  @Get()
  @ApiZodQuery(productQuerySchema)
  list(@Query(new ZodPipe(productQuerySchema)) query: ProductQuery) {
    return this.products.list(query, { admin: false });
  }

  @Get(":slug")
  @ApiZodQuery(branchQuery)
  async detail(
    @Req() req: { auth?: AuthContext },
    @Param("slug") slug: string,
    @Query(new ZodPipe(branchQuery)) q: z.infer<typeof branchQuery>,
  ) {
    const product = await this.prisma.product.findFirst({
      where: { slug, deletedAt: null, isActive: true, category: { isActive: true, deletedAt: null } },
      include: productDetailInclude,
    });
    if (!product || product.variants.every((v) => !v.isActive)) throw AppException.notFound("Product");
    // Signed-in customers get "recently viewed"; anonymous visitors are tracked by the app locally.
    if (req.auth?.type === "CUSTOMER") void recordRecentlyViewed(this.redis, req.auth.userId, product.id).catch(() => undefined);
    const data = presentDetail(product, { admin: false, branchId: await this.products.publicBranchId(q.branch) });
    const cakeOptions = product.isCustomCake
      ? await this.prisma.cakeOption.findMany({ where: { isActive: true }, orderBy: [{ type: "asc" }, { displayOrder: "asc" }] })
      : undefined;
    return {
      data: {
        ...data,
        ...(cakeOptions
          ? {
              cakeOptions: cakeOptions.map((o) => ({
                id: o.id,
                type: o.type,
                name: o.name,
                value: o.value,
                weightKg: o.weightKg?.toFixed(2) ?? null,
                priceAdjustment: o.priceAdjustment.toFixed(2),
                pricePerKg: o.pricePerKg?.toFixed(2) ?? null,
                imageUrl: o.imageUrl,
              })),
            }
          : {}),
      },
    };
  }
}

@ApiTags("admin: catalogue")
@Controller("admin/products")
export class AdminProductsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly products: ProductsService,
    private readonly cache: CatalogCacheService,
    private readonly media: MediaService,
    private readonly audit: AuditService,
    private readonly stock: StockService,
  ) {}

  // ------------------------------------------------------------------ product

  @Get()
  @RequirePermissions(PERMISSIONS.PRODUCTS_VIEW)
  @ApiZodQuery(adminProductQuerySchema)
  async list(@Query(new ZodPipe(adminProductQuerySchema)) query: AdminProductQuery) {
    const page = await this.products.list(query, { admin: true });
    // The public list shape has no on/off flags; staff need them to manage the menu.
    const flags = await this.prisma.product.findMany({
      where: { id: { in: page.data.map((p) => p.id) } },
      select: { id: true, isActive: true, availableOnline: true, availableInPos: true },
    });
    const byId = new Map(flags.map((f) => [f.id, f]));
    return { ...page, data: page.data.map((p) => ({ ...p, isActive: byId.get(p.id)?.isActive ?? false, availableOnline: byId.get(p.id)?.availableOnline ?? false, availableInPos: byId.get(p.id)?.availableInPos ?? false })) };
  }

  @Get(":id")
  @RequirePermissions(PERMISSIONS.PRODUCTS_VIEW)
  async get(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string) {
    return { data: presentDetail(await this.load(id), { admin: true, branchId: auth.branchId }) };
  }

  @Post()
  @RequirePermissions(PERMISSIONS.PRODUCTS_CREATE)
  @ApiZodBody(createProductSchema)
  async create(@CurrentUser() auth: AuthContext, @Body(new ZodPipe(createProductSchema)) body: CreateProductInput) {
    for (const img of body.images) this.media.assertOwnedImage(img.url, img.storageKey, "PRODUCT_IMAGE");
    const created = await this.products.create(body);
    await this.stock.syncFinishedItems();
    await this.cache.bust();
    await this.audit.log({ actorId: auth.userId, action: "product.create", entityType: "product", entityId: created.id, after: body });
    return { data: presentDetail(await this.load(created.id), { admin: true, branchId: auth.branchId }) };
  }

  @Patch(":id")
  @RequirePermissions(PERMISSIONS.PRODUCTS_UPDATE)
  @ApiZodBody(updateProductSchema)
  async update(
    @CurrentUser() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodPipe(updateProductSchema)) body: UpdateProductInput,
  ) {
    const before = await this.load(id);
    const data: Prisma.ProductUncheckedUpdateInput = { ...body, tags: body.tags === undefined ? undefined : toJson(body.tags) };
    if (body.categoryId && body.categoryId !== before.categoryId) {
      const category = await this.products.resolveCategory(body.categoryId);
      if (category.catalogType !== before.catalogType) {
        data.catalogType = category.catalogType;
        if (!body.kitchenStation) data.kitchenStation = this.products.defaultStation(category.catalogType);
      }
    }
    await this.products.assertTaxRate(body.taxRateId);
    if (body.slug && body.slug !== before.slug) {
      const clash = await this.prisma.product.findUnique({ where: { slug: body.slug }, select: { id: true } });
      if (clash) throw AppException.conflict("DUPLICATE", "Another product already uses this URL slug");
    }
    await this.prisma.product.update({ where: { id }, data });
    await this.cache.bust();
    await this.audit.log({ actorId: auth.userId, action: "product.update", entityType: "product", entityId: id, before: pick(before, Object.keys(body)), after: body });
    return { data: presentDetail(await this.load(id), { admin: true, branchId: auth.branchId }) };
  }

  @Post(":id/toggle")
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.PRODUCTS_UPDATE)
  @ApiZodBody(toggleSchema)
  async toggle(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(toggleSchema)) body: z.infer<typeof toggleSchema>) {
    await this.load(id);
    await this.prisma.product.update({ where: { id }, data: { isActive: body.isActive } });
    await this.cache.bust();
    await this.audit.log({ actorId: auth.userId, action: body.isActive ? "product.enable" : "product.disable", entityType: "product", entityId: id });
    return { data: { id, isActive: body.isActive } };
  }

  @Delete(":id")
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions(PERMISSIONS.PRODUCTS_DELETE)
  async remove(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string) {
    const product = await this.load(id);
    // Soft delete: order history keeps pointing at it. Free slug, SKUs and barcodes for reuse.
    await this.prisma.$transaction([
      ...product.variants.map((v) =>
        this.prisma.productVariant.update({
          where: { id: v.id },
          data: { deletedAt: v.deletedAt ?? new Date(), isActive: false, sku: tombstone(v.sku, 40), barcode: null },
        }),
      ),
      this.prisma.product.update({
        where: { id },
        data: { deletedAt: new Date(), isActive: false, isFeatured: false, slug: tombstone(product.slug, 120) },
      }),
    ]);
    await this.cache.bust();
    await this.audit.log({ actorId: auth.userId, action: "product.delete", entityType: "product", entityId: id, before: { name: product.name, slug: product.slug } });
  }

  // ----------------------------------------------------------------- variants

  @Post(":id/variants")
  @RequirePermissions(PERMISSIONS.PRODUCTS_UPDATE, PERMISSIONS.PRODUCTS_PRICE)
  @ApiZodBody(variantSchema)
  async addVariant(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(variantSchema)) body: VariantInput) {
    const product = await this.load(id);
    const live = product.variants.filter((v) => !v.deletedAt);
    if (live.length >= 30) throw new AppException("VARIANT_LIMIT", "A product can have up to 30 variants");
    const variant = await this.prisma.$transaction(async (tx) => {
      const makeDefault = body.isDefault || live.length === 0;
      if (makeDefault) await tx.productVariant.updateMany({ where: { productId: id, isDefault: true }, data: { isDefault: false } });
      return tx.productVariant.create({
        data: { ...body, productId: id, isDefault: makeDefault, displayOrder: body.displayOrder ?? live.length * 10 },
      });
    });
    await this.cache.bust();
    await this.stock.syncFinishedItems();
    await this.audit.log({ actorId: auth.userId, action: "product.variant_create", entityType: "product_variant", entityId: variant.id, after: body });
    return { data: { id: variant.id } };
  }

  @Patch(":id/variants/:variantId")
  @RequirePermissions(PERMISSIONS.PRODUCTS_UPDATE)
  @ApiZodBody(updateVariantSchema)
  async updateVariant(
    @CurrentUser() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("variantId", ParseUUIDPipe) variantId: string,
    @Body(new ZodPipe(updateVariantSchema)) body: z.infer<typeof updateVariantSchema>,
  ) {
    const touchesPrice = ProductsService.PRICE_FIELDS.some((f) => body[f] !== undefined);
    if (touchesPrice && !auth.permissions.has(PERMISSIONS.PRODUCTS_PRICE)) {
      throw AppException.forbidden("Changing prices needs the products.price permission");
    }
    const variant = await this.prisma.productVariant.findFirst({ where: { id: variantId, productId: id, deletedAt: null } });
    if (!variant) throw AppException.notFound("Variant");
    const mrp = Number(body.mrp ?? variant.mrp);
    const selling = Number(body.sellingPrice ?? variant.sellingPrice);
    if (selling > mrp) throw AppException.validation([{ path: "sellingPrice", message: "Selling price cannot exceed MRP" }]);
    if (body.isActive === false && variant.isDefault) {
      throw AppException.conflict("DEFAULT_VARIANT", "Make another variant the default before disabling this one");
    }
    await this.prisma.$transaction(async (tx) => {
      if (body.isDefault) await tx.productVariant.updateMany({ where: { productId: id, isDefault: true }, data: { isDefault: false } });
      await tx.productVariant.update({ where: { id: variantId }, data: body });
      if (touchesPrice) {
        await this.audit.log(
          {
            actorId: auth.userId,
            action: "product.price_change",
            entityType: "product_variant",
            entityId: variantId,
            before: { mrp: variant.mrp.toFixed(2), sellingPrice: variant.sellingPrice.toFixed(2), costPrice: variant.costPrice?.toFixed(2) ?? null },
            after: { mrp: body.mrp, sellingPrice: body.sellingPrice, costPrice: body.costPrice },
          },
          tx,
        );
      }
    });
    await this.cache.bust();
    await this.stock.syncFinishedItems();
    return { data: presentDetail(await this.load(id), { admin: true, branchId: auth.branchId }).variants.find((v) => v.id === variantId) };
  }

  @Delete(":id/variants/:variantId")
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions(PERMISSIONS.PRODUCTS_UPDATE)
  async removeVariant(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string, @Param("variantId", ParseUUIDPipe) variantId: string) {
    const product = await this.load(id);
    const variant = product.variants.find((v) => v.id === variantId && !v.deletedAt);
    if (!variant) throw AppException.notFound("Variant");
    const others = product.variants.filter((v) => v.id !== variantId && !v.deletedAt);
    if (others.length === 0) throw AppException.conflict("LAST_VARIANT", "A product needs at least one variant");
    await this.prisma.$transaction(async (tx) => {
      await tx.productVariant.update({
        where: { id: variantId },
        data: { deletedAt: new Date(), isActive: false, isDefault: false, sku: tombstone(variant.sku, 40), barcode: null },
      });
      if (variant.isDefault) {
        const next = others.find((v) => v.isActive) ?? others[0]!;
        await tx.productVariant.update({ where: { id: next.id }, data: { isDefault: true, isActive: true } });
      }
    });
    await this.cache.bust();
    await this.audit.log({ actorId: auth.userId, action: "product.variant_delete", entityType: "product_variant", entityId: variantId, before: { sku: variant.sku } });
  }

  // ------------------------------------------------------------------- add-ons

  @Post(":id/addons")
  @RequirePermissions(PERMISSIONS.PRODUCTS_UPDATE)
  @ApiZodBody(addonSchema)
  async addAddon(@Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(addonSchema)) body: z.infer<typeof addonSchema>) {
    await this.load(id);
    const addon = await this.prisma.productAddon.create({ data: { ...body, productId: id } });
    await this.cache.bust();
    return { data: { ...addon, price: addon.price.toFixed(2) } };
  }

  @Patch(":id/addons/:addonId")
  @RequirePermissions(PERMISSIONS.PRODUCTS_UPDATE)
  @ApiZodBody(updateAddonSchema)
  async updateAddon(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("addonId", ParseUUIDPipe) addonId: string,
    @Body(new ZodPipe(updateAddonSchema)) body: z.infer<typeof updateAddonSchema>,
  ) {
    const updated = await this.prisma.productAddon.updateMany({ where: { id: addonId, productId: id, deletedAt: null }, data: body });
    if (updated.count !== 1) throw AppException.notFound("Add-on");
    await this.cache.bust();
    const addon = await this.prisma.productAddon.findUniqueOrThrow({ where: { id: addonId } });
    return { data: { ...addon, price: addon.price.toFixed(2) } };
  }

  @Delete(":id/addons/:addonId")
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions(PERMISSIONS.PRODUCTS_UPDATE)
  async removeAddon(@Param("id", ParseUUIDPipe) id: string, @Param("addonId", ParseUUIDPipe) addonId: string) {
    const updated = await this.prisma.productAddon.updateMany({
      where: { id: addonId, productId: id, deletedAt: null },
      data: { deletedAt: new Date(), isActive: false },
    });
    if (updated.count !== 1) throw AppException.notFound("Add-on");
    await this.cache.bust();
  }

  // -------------------------------------------------------------------- images

  @Post(":id/images")
  @RequirePermissions(PERMISSIONS.PRODUCTS_UPDATE)
  @ApiZodBody(imageSchema)
  async addImage(@Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(imageSchema)) body: ImageInput) {
    const product = await this.load(id);
    if (product.images.length >= 15) throw new AppException("IMAGE_LIMIT", "A product can have up to 15 images");
    this.media.assertOwnedImage(body.url, body.storageKey, "PRODUCT_IMAGE");
    const image = await this.prisma.$transaction(async (tx) => {
      const makePrimary = body.isPrimary || product.images.length === 0;
      if (makePrimary) await tx.productImage.updateMany({ where: { productId: id }, data: { isPrimary: false } });
      return tx.productImage.create({
        data: { ...body, productId: id, isPrimary: makePrimary, displayOrder: body.displayOrder ?? product.images.length * 10 },
      });
    });
    await this.cache.bust();
    return { data: image };
  }

  @Patch(":id/images/:imageId")
  @RequirePermissions(PERMISSIONS.PRODUCTS_UPDATE)
  @ApiZodBody(updateImageSchema)
  async updateImage(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("imageId", ParseUUIDPipe) imageId: string,
    @Body(new ZodPipe(updateImageSchema)) body: z.infer<typeof updateImageSchema>,
  ) {
    const image = await this.prisma.productImage.findFirst({ where: { id: imageId, productId: id } });
    if (!image) throw AppException.notFound("Image");
    const updated = await this.prisma.$transaction(async (tx) => {
      if (body.isPrimary) await tx.productImage.updateMany({ where: { productId: id }, data: { isPrimary: false } });
      return tx.productImage.update({ where: { id: imageId }, data: body });
    });
    await this.cache.bust();
    return { data: updated };
  }

  @Delete(":id/images/:imageId")
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions(PERMISSIONS.PRODUCTS_UPDATE)
  async removeImage(@Param("id", ParseUUIDPipe) id: string, @Param("imageId", ParseUUIDPipe) imageId: string) {
    const image = await this.prisma.productImage.findFirst({ where: { id: imageId, productId: id } });
    if (!image) throw AppException.notFound("Image");
    await this.prisma.$transaction(async (tx) => {
      await tx.productImage.delete({ where: { id: imageId } });
      if (image.isPrimary) {
        const next = await tx.productImage.findFirst({ where: { productId: id }, orderBy: { displayOrder: "asc" } });
        if (next) await tx.productImage.update({ where: { id: next.id }, data: { isPrimary: true } });
      }
    });
    await this.cache.bust();
    void this.media.destroy(image.storageKey);
  }

  // -------------------------------------------------------------- availability

  @Put(":id/availability")
  @RequirePermissions(PERMISSIONS.PRODUCTS_UPDATE)
  @ApiZodBody(availabilitySchema)
  async setAvailability(
    @CurrentUser() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodPipe(availabilitySchema)) body: AvailabilityInput,
  ) {
    await this.load(id);
    const branchId = body.branchId ?? auth.branchId ?? (await this.products.publicBranchId());
    if (!branchId) throw AppException.validation([{ path: "branchId", message: "Branch is required" }]);
    const branch = await this.prisma.branch.findFirst({ where: { id: branchId, deletedAt: null } });
    if (!branch) throw AppException.validation([{ path: "branchId", message: "Branch not found" }]);
    const outOfStockUntil = body.outOfStockUntil === undefined ? undefined : body.outOfStockUntil ? new Date(body.outOfStockUntil) : null;

    const rules = body.rules.length ? body.rules : [{ dayOfWeek: null, isAvailable: true, availableFrom: null, availableTo: null, dailyLimit: null }];
    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.productAvailability.findMany({ where: { productId: id, branchId } });
      const keepSoldOut = outOfStockUntil === undefined ? (existing.find((e) => e.outOfStockUntil)?.outOfStockUntil ?? null) : outOfStockUntil;
      await tx.productAvailability.deleteMany({ where: { productId: id, branchId } });
      await tx.productAvailability.createMany({
        data: rules.map((r) => ({
          productId: id,
          branchId,
          dayOfWeek: r.dayOfWeek,
          isAvailable: r.isAvailable,
          availableFrom: r.availableFrom ?? null,
          availableTo: r.availableTo ?? null,
          dailyLimit: r.dailyLimit ?? null,
          outOfStockUntil: keepSoldOut,
        })),
      });
      await this.audit.log({ actorId: auth.userId, branchId, action: "product.availability_update", entityType: "product", entityId: id, after: body }, tx);
    });
    await this.cache.bust();
    const product = await this.load(id);
    return {
      data: {
        branchId,
        rules: product.availability.filter((a) => a.branchId === branchId),
        now: presentDetail(product, { admin: true, branchId }).availability,
      },
    };
  }

  private async load(id: string) {
    const product = await this.prisma.product.findFirst({ where: { id, deletedAt: null }, include: productDetailInclude });
    if (!product) throw AppException.notFound("Product");
    return product;
  }
}

function pick(obj: object, keys: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of keys) out[k] = (obj as Record<string, unknown>)[k];
  return out;
}
