import { Inject, Injectable } from "@nestjs/common";
import { Prisma } from "@erp/database";
import type { AdminProductQuery, CreateProductInput, ProductQuery } from "@erp/validation";
import { ENV, type Env } from "../config/env";
import { AppException } from "../common/errors";
import { pageMeta, slugify } from "../common/format";
import { PrismaService } from "../common/prisma.service";
import { descendantIds } from "./categories.controller";
import { presentListItem, productListInclude } from "./product.presenter";

const STATION_FOR: Record<string, "FOOD_KITCHEN" | "BAKERY"> = { FOOD: "FOOD_KITCHEN", BAKERY: "BAKERY" };

@Injectable()
export class ProductsService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly prisma: PrismaService,
  ) {}

  /** Branch for public reads: `?branch=CODE`, else the configured default branch. */
  async publicBranchId(code?: string): Promise<string | null> {
    const branch = await this.prisma.branch.findFirst({
      where: { code: code ?? this.env.DEFAULT_BRANCH_CODE, deletedAt: null, isActive: true },
      select: { id: true },
    });
    return branch?.id ?? null;
  }

  /** Typo-tolerant search ids, best match first (pg_trgm). */
  private async searchIds(q: string): Promise<string[]> {
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT p.id FROM products p
      LEFT JOIN categories c ON c.id = p.category_id
      WHERE p.deleted_at IS NULL
        AND (p.name ILIKE '%' || ${q} || '%'
             OR similarity(p.name, ${q}) > 0.25
             OR ${q.toLowerCase()} = ANY(p.tags)
             OR c.name ILIKE '%' || ${q} || '%')
      ORDER BY (p.name ILIKE ${q} || '%') DESC, similarity(p.name, ${q}) DESC, p.total_sold DESC
      LIMIT 500`;
    return rows.map((r) => r.id);
  }

  async list(query: ProductQuery | AdminProductQuery, opts: { admin: boolean }) {
    const where: Prisma.ProductWhereInput = { deletedAt: null };
    const admin = opts.admin ? (query as AdminProductQuery) : null;
    if (!admin) Object.assign(where, { isActive: true, availableOnline: true, category: { isActive: true, deletedAt: null } });
    else if (admin.status !== "all") where.isActive = admin.status === "active";
    if (admin?.categoryId) where.categoryId = { in: await descendantIds(this.prisma, admin.categoryId) };

    if (query.category) {
      const category = await this.prisma.category.findFirst({ where: { slug: query.category, deletedAt: null }, select: { id: true } });
      if (!category) return { data: [], meta: pageMeta(query.page, query.pageSize, 0) };
      where.categoryId = { in: await descendantIds(this.prisma, category.id) };
    }
    if (query.catalogType) where.catalogType = query.catalogType;
    if (query.diet) where.dietType = query.diet;
    if (query.featured !== undefined) where.isFeatured = query.featured;
    if (query.recommended !== undefined) where.isRecommended = query.recommended;
    if (query.customCake !== undefined) where.isCustomCake = query.customCake;
    if (query.tag) where.tags = { has: query.tag };
    if (query.minPrice !== undefined || query.maxPrice !== undefined) {
      where.variants = {
        some: {
          deletedAt: null,
          isActive: true,
          sellingPrice: {
            ...(query.minPrice !== undefined ? { gte: query.minPrice } : {}),
            ...(query.maxPrice !== undefined ? { lte: query.maxPrice } : {}),
          },
        },
      };
    }

    let relevance: string[] | null = null;
    if (query.q) {
      relevance = await this.searchIds(query.q);
      where.id = { in: relevance };
    }

    const sort = query.sort ?? (relevance ? "relevance" : "popular");
    const orderBy: Prisma.ProductOrderByWithRelationInput[] =
      sort === "new"
        ? [{ createdAt: "desc" }]
        : sort === "rating"
          ? [{ ratingAverage: "desc" }, { ratingCount: "desc" }]
          : sort === "name"
            ? [{ name: "asc" }]
            : [{ isFeatured: "desc" }, { totalSold: "desc" }, { displayOrder: "asc" }, { name: "asc" }];

    // Price and relevance sorts need computed values, so sort in memory over the filtered set.
    if (sort === "price" || sort === "-price" || sort === "relevance") {
      const all = await this.prisma.product.findMany({ where, include: productListInclude });
      const items = all.map(presentListItem);
      if (sort === "relevance" && relevance) {
        const rank = new Map(relevance.map((id, i) => [id, i]));
        items.sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
      } else {
        const dir = sort === "price" ? 1 : -1;
        items.sort((a, b) => dir * (Number(a.priceFrom ?? Infinity) - Number(b.priceFrom ?? Infinity)));
      }
      const start = (query.page - 1) * query.pageSize;
      return { data: items.slice(start, start + query.pageSize), meta: pageMeta(query.page, query.pageSize, items.length) };
    }

    const [rows, total] = await this.prisma.$transaction([
      this.prisma.product.findMany({
        where,
        include: productListInclude,
        orderBy,
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.product.count({ where }),
    ]);
    return { data: rows.map(presentListItem), meta: pageMeta(query.page, query.pageSize, total) };
  }

  async resolveCategory(categoryId: string) {
    const category = await this.prisma.category.findFirst({ where: { id: categoryId, deletedAt: null } });
    if (!category) throw AppException.validation([{ path: "categoryId", message: "Category not found" }]);
    return category;
  }

  async assertTaxRate(taxRateId: string | null | undefined) {
    if (!taxRateId) return;
    const tax = await this.prisma.taxRate.findFirst({ where: { id: taxRateId, isActive: true } });
    if (!tax) throw AppException.validation([{ path: "taxRateId", message: "Tax rate not found" }]);
  }

  async uniqueSlug(name: string, excludeId?: string): Promise<string> {
    const base = slugify(name) || "product";
    for (let i = 0; i < 50; i++) {
      const candidate = i === 0 ? base : `${base}-${i + 1}`;
      const hit = await this.prisma.product.findUnique({ where: { slug: candidate }, select: { id: true } });
      if (!hit || hit.id === excludeId) return candidate;
    }
    return `${base}-${Date.now().toString(36)}`;
  }

  defaultStation(catalogType: string) {
    return STATION_FOR[catalogType] ?? "FOOD_KITCHEN";
  }

  async create(input: CreateProductInput) {
    const category = await this.resolveCategory(input.categoryId);
    await this.assertTaxRate(input.taxRateId);
    const { variants, addons, images, ...fields } = input;
    const hasDefault = variants.some((v) => v.isDefault);
    const primaryIndex = Math.max(0, images.findIndex((i) => i.isPrimary));
    return this.prisma.product.create({
      data: {
        ...fields,
        slug: input.slug ?? (await this.uniqueSlug(input.name)),
        catalogType: category.catalogType,
        kitchenStation: input.kitchenStation ?? this.defaultStation(category.catalogType),
        variants: {
          create: variants.map((v, i) => ({ ...v, isDefault: hasDefault ? v.isDefault : i === 0, displayOrder: v.displayOrder ?? i * 10 })),
        },
        addons: { create: addons.map((a, i) => ({ ...a, displayOrder: a.displayOrder ?? i * 10 })) },
        images: { create: images.map((img, i) => ({ ...img, isPrimary: i === primaryIndex, displayOrder: img.displayOrder ?? i * 10 })) },
      },
    });
  }

  /** Price-bearing fields that need products.price on update. */
  static readonly PRICE_FIELDS = ["mrp", "sellingPrice", "costPrice"] as const;

  isP2002(err: unknown): err is Prisma.PrismaClientKnownRequestError {
    return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
  }
}
