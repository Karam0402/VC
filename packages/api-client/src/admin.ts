/**
 * Admin / staff endpoints, used by apps/web/admin. The API checks every permission again;
 * hiding a menu item in the UI is only for convenience.
 */
import type { HttpClient } from "./client";
import type {
  Banner,
  CakeOption,
  CakeOptionType,
  CategoryNode,
  FulfillmentType,
  Order,
  OrderStatus,
  PaymentStatus,
  PageMeta,
  Paged,
  ProductDetail,
  ProductListItem,
  SlotView,
} from "./types";

type Data<T> = { data: T };
type Q = Record<string, string | number | boolean | undefined | null>;

export interface PosTerminal {
  id: string;
  name: string;
  code: string;
  paperWidthMm: 58 | 80;
  isActive: boolean;
  shiftOpen: boolean;
}

export interface DashboardSplit {
  key: string;
  orders: number;
  sales: string;
}
export interface DashboardTotals {
  orders: number;
  gross: string;
  refunds: string;
  net: string;
  avgOrderValue: string;
  cancelled: number;
  newCustomers: number;
}
export interface Dashboard {
  range: { from: string; to: string; days: number };
  totals: DashboardTotals;
  previous: DashboardTotals;
  series: Array<{ date: string; orders: number; sales: string }>;
  topProducts: Array<{ name: string; quantity: number; revenue: string }>;
  byPaymentMethod: DashboardSplit[];
  byChannel: DashboardSplit[];
  byFulfillment: DashboardSplit[];
  liveOrders: Partial<Record<OrderStatus, number>>;
  queue: Array<{
    id: string;
    orderNumber: string;
    status: OrderStatus;
    fulfillmentType: FulfillmentType;
    total: string;
    customer: string | null;
    placedAt: string | null;
    scheduledFor: string | null;
  }>;
  notes: string[];
}

export interface AdminOrderRow {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  paymentProvider: string;
  fulfillmentType: FulfillmentType;
  channel: string;
  customer: { fullName: string | null; phone: string | null };
  total: string;
  items: number;
  scheduledFor: string | null;
  slot: string | null;
  createdAt: string;
  version: number;
}
export interface AdminOrder extends Order {
  version: number;
  customerId: string;
  distanceKm: string | null;
  payments: Array<{
    id: string;
    provider: string;
    method: string | null;
    status: string;
    amount: string;
    razorpayPaymentId: string | null;
    paidAt: string | null;
    failureReason: string | null;
  }>;
  history: Array<{
    from: OrderStatus | null;
    to: OrderStatus;
    at: string;
    by: string | null;
    note: string | null;
  }>;
  customer: {
    id: string;
    fullName: string | null;
    phone: string | null;
    email: string | null;
  };
  items: Array<
    Order["items"][number] & { sku: string; kitchenStation: string | null }
  >;
}

export interface AdminCustomerRow {
  id: string;
  fullName: string | null;
  phone: string | null;
  email: string | null;
  status: "ACTIVE" | "SUSPENDED" | "BLOCKED";
  loyaltyBalance: number;
  orders: number;
  spent: string;
  lastOrderAt: string | null;
  joinedAt: string;
  lastLoginAt: string | null;
}
export interface AdminCustomer {
  id: string;
  fullName: string | null;
  phone: string | null;
  email: string | null;
  status: AdminCustomerRow["status"];
  dateOfBirth: string | null;
  anniversaryDate: string | null;
  joinedAt: string;
  lastLoginAt: string | null;
  referralCode: string | null;
  referredBy: { id: string; fullName: string | null } | null;
  referrals: number;
  loyaltyBalance: number;
  stats: { orders: number; spent: string; avgOrderValue: string };
  addresses: Array<{
    id: string;
    label: string;
    recipientName: string;
    phone: string;
    line: string;
    isDefault: boolean;
  }>;
  orders: Array<{
    id: string;
    orderNumber: string;
    status: OrderStatus;
    paymentStatus: PaymentStatus;
    fulfillmentType: FulfillmentType;
    total: string;
    createdAt: string;
  }>;
  loyalty: Array<{
    id: string;
    type: string;
    points: number;
    balanceAfter: number;
    note: string | null;
    createdAt: string;
  }>;
}

export interface Coupon {
  id: string;
  code: string;
  title: string;
  description: string | null;
  discountType: "PERCENTAGE" | "FIXED";
  discountValue: string;
  maxDiscount: string | null;
  minOrderValue: string;
  scope: "ORDER" | "PRODUCT" | "CATEGORY";
  productIds: string[];
  categoryIds: string[];
  firstOrderOnly: boolean;
  usageLimitTotal: number | null;
  usageLimitPerUser: number | null;
  usedCount: number;
  validOnline: boolean;
  validInPos: boolean;
  isPublic: boolean;
  startsAt: string;
  expiresAt: string;
  isActive: boolean;
}
export type CouponInput = Omit<
  Coupon,
  "id" | "usedCount" | "description" | "maxDiscount" | "usageLimitTotal"
> & {
  description?: string | null;
  maxDiscount?: string | null;
  usageLimitTotal?: number | null;
};

export interface StoreSettings {
  branchId: string;
  latitude: string | null;
  longitude: string | null;
  acceptsOnlineOrders: boolean;
  deliveryEnabled: boolean;
  pickupEnabled: boolean;
  deliveryRadiusKm: string;
  minOrderValue: string;
  freeDeliveryAbove: string | null;
  pickupLeadMinutes: number;
  hours: Array<{
    id: string;
    dayOfWeek: number;
    opensAt: string;
    closesAt: string;
    isClosed: boolean;
  }>;
  deliveryRules: Array<{
    id: string;
    maxDistanceKm: string;
    charge: string;
    minOrderValue: string;
    isActive: boolean;
  }>;
  slots: Array<
    Omit<SlotView, "available" | "reason"> & {
      maxOrders: number | null;
      isActive: boolean;
    }
  >;
}

export interface BusinessSettings {
  businessName: string;
  legalName: string | null;
  logoUrl: string | null;
  gstin: string | null;
  pan: string | null;
  fssaiLicenseNo: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  whatsappNumber: string | null;
  pricesIncludeTax: boolean;
  loyaltyPointsPerRupee: string;
  loyaltyPointValue: string;
  referralBonusPoints: number;
  paymentConfig: { cod: boolean; online: boolean };
  invoiceConfig: { footerNote: string; termsText: string };
  updatedAt: string;
}

export interface Branch {
  id: string;
  code: string;
  name: string;
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  state: string;
  stateCode: string;
  pincode: string;
  phone: string | null;
  gstin: string | null;
  isActive: boolean;
  needsSetup: boolean;
}

export interface AdminReview {
  id: string;
  rating: number;
  title: string | null;
  comment: string | null;
  status: "PENDING" | "APPROVED" | "REJECTED";
  adminReply: string | null;
  createdAt: string;
  user: { id: string; fullName: string | null; phone: string | null };
  product: { id: string; name: string; slug: string };
}

export interface Role {
  id: string;
  code: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  userCount: number;
  permissions: string[];
}

export type AdminBanner = Banner & { isActive: boolean };

export type AdminProduct = Omit<ProductDetail, "variants" | "images"> & {
  kitchenStation: "FOOD_KITCHEN" | "BAKERY" | "BEVERAGE" | "NONE";
  availabilityRules: Array<{
    dayOfWeek: number | null;
    isAvailable: boolean;
    availableFrom: string | null;
    availableTo: string | null;
    dailyLimit: number | null;
    outOfStockUntil: string | null;
    branchId: string;
  }>;
  isActive: boolean;
  availableOnline: boolean;
  availableInPos: boolean;
  displayOrder: number;
  totalSold: number;
  variants: Array<
    ProductDetail["variants"][number] & {
      costPrice: string | null;
      trackStock: boolean;
      displayOrder: number;
    }
  >;
  images: Array<ProductDetail["images"][number] & { storageKey?: string }>;
};

export function createAdminApi(http: HttpClient) {
  const get = <T>(path: string, query?: Q) => http.request<T>(path, { query });
  const unwrap = <T>(p: Promise<Data<T>>) => p.then((r) => r.data);
  const send = <T>(
    method: "POST" | "PUT" | "PATCH" | "DELETE",
    path: string,
    body?: unknown,
  ) => unwrap(http.request<Data<T>>(path, { method, body }));

  return {
    dashboard: (query: { from?: string; to?: string } = {}) =>
      unwrap(get<Data<Dashboard>>("/admin/dashboard", query)),

    orders: {
      list: (query: Q = {}) =>
        get<Paged<AdminOrderRow>>("/admin/orders", query),
      get: (id: string) => unwrap(get<Data<AdminOrder>>(`/admin/orders/${id}`)),
      setStatus: (
        id: string,
        body: {
          status: OrderStatus;
          version: number;
          note?: string;
          deliveryPartnerName?: string;
          deliveryPartnerPhone?: string;
        },
      ) => send<AdminOrder>("PATCH", `/admin/orders/${id}/status`, body),
      refund: (id: string, body: { amount: string; reason: string }) =>
        send<{ id: string; amount: string; status: string }>(
          "POST",
          `/admin/orders/${id}/refunds`,
          body,
        ),
      invoice: (id: string) => http.blob(`/admin/orders/${id}/invoice.pdf`),
    },

    products: {
      list: (query: Q = {}) =>
        get<
          Paged<
            ProductListItem & {
              isActive: boolean;
              availableOnline: boolean;
              availableInPos: boolean;
            }
          >
        >("/admin/products", query),
      get: (id: string) =>
        unwrap(get<Data<AdminProduct>>(`/admin/products/${id}`)),
      create: (body: unknown) =>
        send<AdminProduct>("POST", "/admin/products", body),
      update: (id: string, body: unknown) =>
        send<AdminProduct>("PATCH", `/admin/products/${id}`, body),
      toggle: (id: string, isActive: boolean) =>
        send<{ id: string; isActive: boolean }>(
          "POST",
          `/admin/products/${id}/toggle`,
          { isActive },
        ),
      remove: (id: string) =>
        http.request<void>(`/admin/products/${id}`, { method: "DELETE" }),
      addVariant: (id: string, body: unknown) =>
        send<{ id: string }>("POST", `/admin/products/${id}/variants`, body),
      updateVariant: (id: string, variantId: string, body: unknown) =>
        send<{ id: string }>(
          "PATCH",
          `/admin/products/${id}/variants/${variantId}`,
          body,
        ),
      removeVariant: (id: string, variantId: string) =>
        http.request<void>(`/admin/products/${id}/variants/${variantId}`, {
          method: "DELETE",
        }),
      addAddon: (id: string, body: unknown) =>
        send<{ id: string }>("POST", `/admin/products/${id}/addons`, body),
      updateAddon: (id: string, addonId: string, body: unknown) =>
        send<{ id: string }>(
          "PATCH",
          `/admin/products/${id}/addons/${addonId}`,
          body,
        ),
      removeAddon: (id: string, addonId: string) =>
        http.request<void>(`/admin/products/${id}/addons/${addonId}`, {
          method: "DELETE",
        }),
      addImage: (
        id: string,
        body: {
          url: string;
          storageKey: string;
          altText?: string | null;
          isPrimary?: boolean;
        },
      ) => send<{ id: string }>("POST", `/admin/products/${id}/images`, body),
      updateImage: (id: string, imageId: string, body: unknown) =>
        send<{ id: string }>(
          "PATCH",
          `/admin/products/${id}/images/${imageId}`,
          body,
        ),
      removeImage: (id: string, imageId: string) =>
        http.request<void>(`/admin/products/${id}/images/${imageId}`, {
          method: "DELETE",
        }),
      setAvailability: (
        id: string,
        body: {
          outOfStockUntil?: string | null;
          rules: Array<{
            dayOfWeek: number | null;
            isAvailable: boolean;
            availableFrom?: string | null;
            availableTo?: string | null;
            dailyLimit?: number | null;
          }>;
        },
      ) => send<unknown>("PUT", `/admin/products/${id}/availability`, body),
      taxRates: () =>
        unwrap(
          get<Data<Array<{ id: string; name: string; rate: string }>>>(
            "/admin/tax-rates",
          ),
        ),
    },

    categories: {
      tree: () => unwrap(get<Data<CategoryNode[]>>("/admin/categories")),
      create: (body: unknown) =>
        send<CategoryNode>("POST", "/admin/categories", body),
      update: (id: string, body: unknown) =>
        send<CategoryNode>("PATCH", `/admin/categories/${id}`, body),
      remove: (id: string) =>
        http.request<void>(`/admin/categories/${id}`, { method: "DELETE" }),
    },

    cakeOptions: {
      list: () => unwrap(get<Data<CakeOption[]>>("/admin/cake-options")),
      create: (body: { type: CakeOptionType } & Record<string, unknown>) =>
        send<CakeOption>("POST", "/admin/cake-options", body),
      update: (id: string, body: unknown) =>
        send<CakeOption>("PATCH", `/admin/cake-options/${id}`, body),
      remove: (id: string) =>
        http.request<void>(`/admin/cake-options/${id}`, { method: "DELETE" }),
    },

    banners: {
      list: () => unwrap(get<Data<AdminBanner[]>>("/admin/banners")),
      create: (body: unknown) =>
        send<AdminBanner>("POST", "/admin/banners", body),
      update: (id: string, body: unknown) =>
        send<AdminBanner>("PATCH", `/admin/banners/${id}`, body),
      remove: (id: string) =>
        http.request<void>(`/admin/banners/${id}`, { method: "DELETE" }),
    },

    reviews: {
      list: (query: Q = {}) =>
        get<{ data: AdminReview[]; meta: PageMeta }>("/admin/reviews", query),
      moderate: (
        id: string,
        body: { status?: "APPROVED" | "REJECTED"; adminReply?: string | null },
      ) => send<AdminReview>("PATCH", `/admin/reviews/${id}`, body),
    },

    customers: {
      list: (query: Q = {}) =>
        get<Paged<AdminCustomerRow>>("/admin/customers", query),
      get: (id: string) =>
        unwrap(get<Data<AdminCustomer>>(`/admin/customers/${id}`)),
      adjustPoints: (id: string, points: number, note: string) =>
        send<{ loyaltyBalance: number }>(
          "POST",
          `/admin/customers/${id}/loyalty`,
          { points, note },
        ),
      setStatus: (id: string, status: "ACTIVE" | "BLOCKED", reason: string) =>
        send<AdminCustomer>("PATCH", `/admin/customers/${id}/status`, {
          status,
          reason,
        }),
    },

    coupons: {
      list: (query: Q = {}) => get<Paged<Coupon>>("/admin/coupons", query),
      create: (body: CouponInput) =>
        send<Coupon>("POST", "/admin/coupons", body),
      update: (id: string, body: Partial<CouponInput>) =>
        send<Coupon>("PATCH", `/admin/coupons/${id}`, body),
      remove: (id: string) =>
        http.request<void>(`/admin/coupons/${id}`, { method: "DELETE" }),
    },

    store: {
      get: () => unwrap(get<Data<StoreSettings>>("/admin/store")),
      update: (
        body: Partial<{
          latitude: number;
          longitude: number;
          acceptsOnlineOrders: boolean;
          deliveryEnabled: boolean;
          pickupEnabled: boolean;
          deliveryRadiusKm: number;
          minOrderValue: string;
          freeDeliveryAbove: string | null;
          pickupLeadMinutes: number;
        }>,
      ) => send<StoreSettings>("PATCH", "/admin/store", body),
      setHours: (
        days: Array<{
          dayOfWeek: number;
          opensAt: string;
          closesAt: string;
          isClosed?: boolean;
        }>,
      ) => send<StoreSettings>("PUT", "/admin/store/hours", { days }),
      addRule: (body: {
        maxDistanceKm: number;
        charge: string;
        minOrderValue?: string;
      }) => send<StoreSettings>("POST", "/admin/store/delivery-rules", body),
      removeRule: (id: string) =>
        send<StoreSettings>("DELETE", `/admin/store/delivery-rules/${id}`),
      addSlot: (body: {
        label: string;
        startsAt: string;
        endsAt: string;
        maxOrders?: number | null;
        extraCharge?: string;
      }) => send<StoreSettings>("POST", "/admin/store/slots", body),
      updateSlot: (
        id: string,
        body: { isActive?: boolean; maxOrders?: number | null },
      ) => send<StoreSettings>("PATCH", `/admin/store/slots/${id}`, body),
    },

    settings: {
      get: () => unwrap(get<Data<BusinessSettings>>("/admin/settings")),
      update: (body: Partial<Omit<BusinessSettings, "updatedAt">>) =>
        send<BusinessSettings>("PATCH", "/admin/settings", body),
      branches: () =>
        get<{ data: Branch[]; meta: { states: string[] } }>("/admin/branches"),
      updateBranch: (
        id: string,
        body: Partial<Omit<Branch, "id" | "code" | "stateCode" | "needsSetup">>,
      ) => send<Branch>("PATCH", `/admin/branches/${id}`, body),
      holidays: (branchId: string) =>
        unwrap(
          get<
            Data<
              Array<{
                id: string;
                date: string;
                reason: string | null;
                acceptPreorders: boolean;
              }>
            >
          >(`/admin/branches/${branchId}/holidays`),
        ),
      addHoliday: (
        branchId: string,
        body: { date: string; reason?: string; acceptPreorders?: boolean },
      ) =>
        send<
          Array<{
            id: string;
            date: string;
            reason: string | null;
            acceptPreorders: boolean;
          }>
        >("POST", `/admin/branches/${branchId}/holidays`, body),
      terminals: (branchId: string) =>
        unwrap(
          get<Data<PosTerminal[]>>(`/admin/branches/${branchId}/terminals`),
        ),
      addTerminal: (
        branchId: string,
        body: {
          name: string;
          code: string;
          paperWidthMm: 58 | 80;
          isActive?: boolean;
        },
      ) =>
        send<PosTerminal[]>(
          "POST",
          `/admin/branches/${branchId}/terminals`,
          body,
        ),
      updateTerminal: (
        branchId: string,
        id: string,
        body: Partial<{
          name: string;
          code: string;
          paperWidthMm: 58 | 80;
          isActive: boolean;
        }>,
      ) =>
        send<PosTerminal[]>(
          "PATCH",
          `/admin/branches/${branchId}/terminals/${id}`,
          body,
        ),
      removeHoliday: (branchId: string, id: string) =>
        send<
          Array<{
            id: string;
            date: string;
            reason: string | null;
            acceptPreorders: boolean;
          }>
        >("DELETE", `/admin/branches/${branchId}/holidays/${id}`),
    },

    roles: {
      list: () => unwrap(get<Data<Role[]>>("/roles")),
      permissions: () =>
        unwrap(
          get<
            Data<
              Array<{
                id: string;
                code: string;
                module: string;
                description: string | null;
              }>
            >
          >("/permissions"),
        ),
      create: (body: {
        code: string;
        name: string;
        description?: string;
        permissions: string[];
      }) => send<Role>("POST", "/roles", body),
      update: (
        id: string,
        body: { name?: string; description?: string | null },
      ) => send<Role>("PATCH", `/roles/${id}`, body),
      setPermissions: (id: string, permissions: string[]) =>
        send<Role>("PUT", `/roles/${id}/permissions`, { permissions }),
      remove: (id: string) =>
        http.request<void>(`/roles/${id}`, { method: "DELETE" }),
    },
  };
}

export type AdminApi = ReturnType<typeof createAdminApi>;
