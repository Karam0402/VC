import { Injectable } from "@nestjs/common";
import { fromJson, toJson, type Cart, type CartItem } from "@erp/database";
import { paiseToRupees } from "@erp/shared-types";
import type { AddCartItemInput } from "@erp/validation";
import { randomBytes } from "node:crypto";
import type { AuthContext } from "../auth/auth-context";
import { AppException } from "../common/errors";
import { PrismaService } from "../common/prisma.service";
import { CouponService } from "./coupon.service";
import { PricingService, type RawLine, type ResolvedLine } from "./pricing.service";
import { StoreService } from "./store.service";

export const CART_TOKEN_HEADER = "x-cart-token";
const MAX_LINES = 50;

type CartWithItems = Cart & { items: CartItem[] };

export function toRaw(item: CartItem): RawLine {
  return {
    id: item.id,
    productVariantId: item.productVariantId,
    quantity: item.quantity,
    addons: fromJson<RawLine["addons"]>(item.addons, []),
    cake: fromJson<RawLine["cake"]>(item.cakeCustomization, null),
    notes: item.notes,
  };
}

const r = paiseToRupees;

export function presentLine(l: ResolvedLine) {
  const unitTotal = l.unitPrice + l.addonsTotal + (l.cake?.customizationCharge ?? 0);
  return {
    id: l.id,
    productId: l.productId,
    productName: l.productName,
    productSlug: l.productSlug,
    imageUrl: l.imageUrl,
    dietType: l.dietType,
    variantId: l.variantId,
    variantName: l.variantName,
    quantity: l.quantity,
    unitPrice: r(l.unitPrice),
    addons: l.addons.map((a) => ({ addonId: a.addonId, name: a.name, unitPrice: r(a.unitPrice), quantity: a.quantity })),
    cake: l.cake ? { ...l.cake, customizationCharge: r(l.cake.customizationCharge) } : null,
    notes: l.notes,
    unitTotal: r(unitTotal),
    lineTotal: r(unitTotal * l.quantity),
  };
}

/**
 * Carts live on the server so a customer sees the same cart on the website and the app.
 * Guests are identified by an opaque X-Cart-Token; after sign-in the guest cart is merged into theirs.
 */
@Injectable()
export class CartService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly store: StoreService,
    private readonly pricing: PricingService,
    private readonly coupons: CouponService,
  ) {}

  private customer(auth?: AuthContext): string | null {
    return auth?.type === "CUSTOMER" ? auth.userId : null;
  }

  /** Find (or with `create`, make) the caller's cart. Merges a guest cart into the customer's on first sight. */
  async cart(auth: AuthContext | undefined, guestToken: string | undefined, create: boolean): Promise<{ cart: CartWithItems | null; token: string | null }> {
    const branch = await this.store.onlineBranch();
    const userId = this.customer(auth);
    const guest = guestToken && /^[\w-]{20,64}$/.test(guestToken) ? await this.prisma.cart.findUnique({ where: { guestToken }, include: { items: true } }) : null;

    if (userId) {
      let cart = await this.prisma.cart.findUnique({ where: { userId_branchId: { userId, branchId: branch.id } }, include: { items: true } });
      if (guest && guest.userId === null) {
        cart = await this.prisma.$transaction(async (tx) => {
          const target = cart ?? (await tx.cart.create({ data: { userId, branchId: branch.id }, include: { items: true } }));
          for (const item of guest.items) {
            const same = target.items.find((t) => sameLine(t, item));
            if (same) await tx.cartItem.update({ where: { id: same.id }, data: { quantity: Math.min(50, same.quantity + item.quantity) } });
            else await tx.cartItem.update({ where: { id: item.id }, data: { cartId: target.id } });
          }
          if (!target.couponCode && guest.couponCode) await tx.cart.update({ where: { id: target.id }, data: { couponCode: guest.couponCode } });
          await tx.cart.delete({ where: { id: guest.id } });
          return tx.cart.findUniqueOrThrow({ where: { id: target.id }, include: { items: true } });
        });
      }
      if (!cart && create) cart = await this.prisma.cart.create({ data: { userId, branchId: branch.id }, include: { items: true } });
      return { cart, token: null };
    }

    if (guest && guest.userId === null) return { cart: guest, token: guest.guestToken };
    if (!create) return { cart: null, token: null };
    const token = randomBytes(24).toString("base64url");
    const cart = await this.prisma.cart.create({ data: { guestToken: token, branchId: branch.id }, include: { items: true } });
    return { cart, token };
  }

  async view(cart: CartWithItems | null, auth: AuthContext | undefined, token: string | null) {
    const settings = await this.prisma.businessSettings.findFirst();
    if (!cart || !cart.items.length) {
      return { cartToken: token, items: [], issues: [], coupon: cart?.couponCode ? { code: cart.couponCode, applied: false, message: null } : null, totals: null, itemCount: 0 };
    }
    const branch = await this.store.onlineBranch();
    const items = [...cart.items].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    const { lines, issues } = await this.pricing.resolve(items.map(toRaw), branch.id);
    let coupon: { code: string; applied: boolean; message: string | null } | null = null;
    let rule = null;
    if (cart.couponCode) {
      const check = await this.coupons.check(cart.couponCode, this.customer(auth));
      if (check.ok) rule = check.rule;
      coupon = { code: cart.couponCode, applied: false, message: check.ok ? null : check.message };
    }
    const priced = this.pricing.price(lines, { pricesIncludeTax: settings?.pricesIncludeTax ?? true, intraState: true, coupon: rule });
    if (coupon && rule) coupon = { ...coupon, applied: priced.couponDiscount > 0, message: priced.couponMessage };
    return {
      cartToken: token,
      items: lines.map(presentLine),
      issues,
      coupon,
      itemCount: lines.reduce((s, l) => s + l.quantity, 0),
      totals: {
        subtotal: r(priced.subtotal),
        discount: r(priced.couponDiscount),
        tax: r(priced.taxTotal),
        roundOff: r(priced.roundOff),
        total: r(priced.grandTotal),
        taxIncluded: settings?.pricesIncludeTax ?? true,
        note: "Delivery charge and reward points are worked out at checkout",
      },
    };
  }

  async addItem(cart: CartWithItems, input: AddCartItemInput) {
    const branch = await this.store.onlineBranch();
    const raw: RawLine = { id: "new", productVariantId: input.variantId, quantity: input.quantity, addons: input.addons, cake: input.cake ?? null, notes: input.notes ?? null };
    const { issues } = await this.pricing.resolve([raw], branch.id);
    const blocking = issues.find((i) => i.code !== "UNAVAILABLE_NOW") ?? null;
    if (blocking) throw new AppException(blocking.code, blocking.message);
    const data = { productVariantId: input.variantId, addons: normaliseAddons(input.addons), cakeCustomization: input.cake ? toJson(input.cake) : null, notes: input.notes ?? null };
    const same = cart.items.find((i) => sameLine(i, { ...data, cakeCustomization: data.cakeCustomization } as unknown as CartItem));
    if (same) {
      return this.prisma.cartItem.update({ where: { id: same.id }, data: { quantity: Math.min(50, same.quantity + input.quantity) } });
    }
    if (cart.items.length >= MAX_LINES) throw new AppException("CART_FULL", `A cart can hold up to ${MAX_LINES} different items`);
    return this.prisma.cartItem.create({ data: { cartId: cart.id, quantity: input.quantity, ...data, addons: toJson(data.addons), cakeCustomization: data.cakeCustomization ?? undefined } });
  }
}

function normaliseAddons(addons: Array<{ addonId: string; quantity: number }>) {
  return [...addons].sort((a, b) => a.addonId.localeCompare(b.addonId));
}

/** Same product, options and notes: increase quantity instead of adding a new line. Custom cakes never merge. */
function sameLine(a: Pick<CartItem, "productVariantId" | "addons" | "cakeCustomization" | "notes">, b: Pick<CartItem, "productVariantId" | "addons" | "cakeCustomization" | "notes">): boolean {
  if (a.cakeCustomization || b.cakeCustomization) return false;
  return a.productVariantId === b.productVariantId && (a.notes ?? null) === (b.notes ?? null) && JSON.stringify(normaliseAddons((a.addons as never) ?? [])) === JSON.stringify(normaliseAddons((b.addons as never) ?? []));
}
