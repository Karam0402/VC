import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { Category, Prisma } from "@erp/database";
import { PERMISSIONS } from "@erp/shared-types";
import { createCategorySchema, reorderSchema, updateCategorySchema } from "@erp/validation";
import { z } from "zod";
import type { AuthContext } from "../auth/auth-context";
import { AuditService } from "../common/audit.service";
import { CurrentUser, Public, RequirePermissions } from "../common/decorators";
import { AppException } from "../common/errors";
import { slugify, tombstone } from "../common/format";
import { PrismaService } from "../common/prisma.service";
import { ApiZodBody, ApiZodQuery } from "../common/zod-swagger";
import { ZodPipe } from "../common/zod.pipe";
import { CatalogCacheService } from "./catalog-cache.service";

type CreateCategory = z.infer<typeof createCategorySchema>;
type UpdateCategory = z.infer<typeof updateCategorySchema>;

export interface CategoryNode {
  id: string;
  parentId: string | null;
  catalogType: Category["catalogType"];
  name: string;
  slug: string;
  description: string | null;
  imageUrl: string | null;
  bannerUrl: string | null;
  displayOrder: number;
  isActive: boolean;
  showOnHome: boolean;
  productCount: number;
  children: CategoryNode[];
}

export function buildTree(rows: Array<Category & { productCount: number }>): CategoryNode[] {
  const nodes = new Map<string, CategoryNode>();
  for (const r of rows) {
    nodes.set(r.id, {
      id: r.id,
      parentId: r.parentId,
      catalogType: r.catalogType,
      name: r.name,
      slug: r.slug,
      description: r.description,
      imageUrl: r.imageUrl,
      bannerUrl: r.bannerUrl,
      displayOrder: r.displayOrder,
      isActive: r.isActive,
      showOnHome: r.showOnHome,
      productCount: r.productCount,
      children: [],
    });
  }
  const roots: CategoryNode[] = [];
  for (const node of nodes.values()) {
    const parent = node.parentId ? nodes.get(node.parentId) : undefined;
    (parent ? parent.children : roots).push(node);
  }
  const sort = (list: CategoryNode[]) => {
    list.sort((a, b) => a.displayOrder - b.displayOrder || a.name.localeCompare(b.name));
    list.forEach((n) => sort(n.children));
  };
  sort(roots);
  return roots;
}

/** Ids of a category and all its descendants (for "products in Cakes incl. subcategories"). */
export async function descendantIds(prisma: Pick<PrismaService, "$queryRaw">, rootId: string): Promise<string[]> {
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    WITH RECURSIVE tree AS (
      SELECT id FROM categories WHERE id = ${rootId}::uuid AND deleted_at IS NULL
      UNION ALL
      SELECT c.id FROM categories c JOIN tree t ON c.parent_id = t.id WHERE c.deleted_at IS NULL
    ) SELECT id FROM tree`;
  return rows.map((r) => r.id);
}

async function loadCategories(prisma: PrismaService, where: Prisma.CategoryWhereInput) {
  const rows = await prisma.category.findMany({
    where: { deletedAt: null, ...where },
    include: { _count: { select: { products: { where: { deletedAt: null, isActive: true } } } } },
  });
  return rows.map(({ _count, ...c }) => ({ ...c, productCount: _count.products }));
}

const publicTreeQuery = z.object({ catalogType: z.enum(["FOOD", "BAKERY"]).optional() });

@ApiTags("catalogue")
@Public()
@Controller("categories")
export class PublicCategoriesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CatalogCacheService,
  ) {}

  @Get()
  @ApiZodQuery(publicTreeQuery)
  async tree(@Query(new ZodPipe(publicTreeQuery)) q: z.infer<typeof publicTreeQuery>) {
    const data = await this.cache.wrap(`categories:${q.catalogType ?? "all"}`, 300, async () =>
      buildTree(await loadCategories(this.prisma, { isActive: true, ...(q.catalogType ? { catalogType: q.catalogType } : {}) })),
    );
    return { data };
  }

  @Get(":slug")
  async bySlug(@Param("slug") slug: string) {
    const category = await this.prisma.category.findFirst({
      where: { slug, deletedAt: null, isActive: true },
      include: { parent: { select: { id: true, name: true, slug: true } } },
    });
    if (!category) throw AppException.notFound("Category");
    const children = await loadCategories(this.prisma, { parentId: category.id, isActive: true });
    return { data: { ...category, children: buildTree(children) } };
  }
}

@ApiTags("admin: catalogue")
@Controller("admin/categories")
export class AdminCategoriesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CatalogCacheService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @RequirePermissions(PERMISSIONS.PRODUCTS_VIEW)
  async tree() {
    return { data: buildTree(await loadCategories(this.prisma, {})) };
  }

  @Post()
  @RequirePermissions(PERMISSIONS.CATEGORIES_MANAGE)
  @ApiZodBody(createCategorySchema)
  async create(@CurrentUser() auth: AuthContext, @Body(new ZodPipe(createCategorySchema)) body: CreateCategory) {
    if (body.parentId) await this.assertValidParent(body.parentId, body.catalogType, null);
    const displayOrder =
      body.displayOrder ??
      ((await this.prisma.category.aggregate({ where: { parentId: body.parentId ?? null, deletedAt: null }, _max: { displayOrder: true } }))
        ._max.displayOrder ?? 0) + 10;
    const category = await this.prisma.category.create({
      data: { ...body, slug: body.slug ?? (await this.uniqueSlug(body.name)), parentId: body.parentId ?? null, displayOrder },
    });
    await this.cache.bust();
    await this.audit.log({ actorId: auth.userId, action: "category.create", entityType: "category", entityId: category.id, after: category });
    return { data: category };
  }

  @Patch(":id")
  @RequirePermissions(PERMISSIONS.CATEGORIES_MANAGE)
  @ApiZodBody(updateCategorySchema)
  async update(
    @CurrentUser() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodPipe(updateCategorySchema)) body: UpdateCategory,
  ) {
    const before = await this.find(id);
    const catalogType = body.catalogType ?? before.catalogType;
    if (body.parentId) await this.assertValidParent(body.parentId, catalogType, id);
    if (body.catalogType && body.catalogType !== before.catalogType) {
      const products = await this.prisma.product.count({ where: { categoryId: id, deletedAt: null } });
      if (products) throw AppException.conflict("CATEGORY_HAS_PRODUCTS", "Move this category's products before changing food/bakery type");
    }
    const category = await this.prisma.category.update({ where: { id }, data: body });
    await this.cache.bust();
    await this.audit.log({ actorId: auth.userId, action: "category.update", entityType: "category", entityId: id, before, after: category });
    return { data: category };
  }

  @Post("reorder")
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.CATEGORIES_MANAGE)
  @ApiZodBody(reorderSchema)
  async reorder(@Body(new ZodPipe(reorderSchema)) body: z.infer<typeof reorderSchema>) {
    const rows = await this.prisma.category.findMany({ where: { id: { in: body.ids }, deletedAt: null }, select: { parentId: true } });
    if (rows.length !== body.ids.length) throw AppException.notFound("Category");
    if (new Set(rows.map((r) => r.parentId)).size > 1) {
      throw AppException.validation([{ path: "ids", message: "Reorder siblings of one parent at a time" }]);
    }
    await this.prisma.$transaction(body.ids.map((id, i) => this.prisma.category.update({ where: { id }, data: { displayOrder: (i + 1) * 10 } })));
    await this.cache.bust();
    return { data: { ids: body.ids } };
  }

  @Delete(":id")
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions(PERMISSIONS.CATEGORIES_MANAGE)
  async remove(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string) {
    const category = await this.find(id);
    const [children, products] = await Promise.all([
      this.prisma.category.count({ where: { parentId: id, deletedAt: null } }),
      this.prisma.product.count({ where: { categoryId: id, deletedAt: null } }),
    ]);
    if (children || products) {
      throw AppException.conflict("CATEGORY_NOT_EMPTY", `Move or delete its ${children ? "subcategories" : "products"} first`);
    }
    await this.prisma.category.update({
      where: { id },
      data: { deletedAt: new Date(), isActive: false, slug: tombstone(category.slug, 120) },
    });
    await this.cache.bust();
    await this.audit.log({ actorId: auth.userId, action: "category.delete", entityType: "category", entityId: id, before: category });
  }

  private async find(id: string) {
    const category = await this.prisma.category.findFirst({ where: { id, deletedAt: null } });
    if (!category) throw AppException.notFound("Category");
    return category;
  }

  private async assertValidParent(parentId: string, catalogType: Category["catalogType"], selfId: string | null) {
    const parent = await this.prisma.category.findFirst({ where: { id: parentId, deletedAt: null } });
    if (!parent) throw AppException.validation([{ path: "parentId", message: "Parent category not found" }]);
    if (parent.catalogType !== catalogType) {
      throw AppException.validation([{ path: "parentId", message: "Parent must be the same type (food or bakery)" }]);
    }
    if (selfId && (await descendantIds(this.prisma, selfId)).includes(parentId)) {
      throw AppException.validation([{ path: "parentId", message: "A category cannot be moved under itself" }]);
    }
  }

  private async uniqueSlug(name: string): Promise<string> {
    const base = slugify(name) || "category";
    for (let i = 0; i < 50; i++) {
      const candidate = i === 0 ? base : `${base}-${i + 1}`;
      if (!(await this.prisma.category.findUnique({ where: { slug: candidate }, select: { id: true } }))) return candidate;
    }
    return `${base}-${Date.now().toString(36)}`;
  }
}
