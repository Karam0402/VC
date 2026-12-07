/**
 * Response shapes of the ERP API. Money is always a string with 2 decimals ("499.00");
 * dates are ISO strings. Keep these in step with the API presenters.
 */
import type { AvailabilityReason } from "@erp/shared-types";

export type CatalogType = "FOOD" | "BAKERY";
export type DietType = "VEG" | "NON_VEG" | "EGG" | "VEGAN";
export type Platform = "WEB" | "ANDROID" | "IOS";

export interface PageMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}
export interface Paged<T, M = object> {
  data: T[];
  meta: PageMeta & M;
}

// ------------------------------------------------------------------ auth/users

export interface PublicUser {
  id: string;
  type: "CUSTOMER" | "STAFF" | "ADMIN";
  fullName: string | null;
  email: string | null;
  phone: string | null;
  avatarUrl: string | null;
  referralCode: string | null;
  phoneVerified: boolean;
  emailVerified: boolean;
  hasPassword: boolean;
}

export interface Profile extends PublicUser {
  dateOfBirth: string | null;
  anniversaryDate: string | null;
  loyaltyBalance: number;
}

export interface SessionUser extends PublicUser {
  roles: string[];
  permissions: string[];
  branchId: string | null;
}

export interface AuthResponse {
  accessToken: string;
  expiresIn: number;
  /** Only for native apps; the website gets an httpOnly cookie instead. */
  refreshToken?: string;
  refreshExpiresAt?: string;
  user?: PublicUser;
  isNewUser?: boolean;
}

export interface OtpSent {
  expiresIn: number;
  resendIn: number;
}

export interface Address {
  id: string;
  label: "HOME" | "WORK" | "OTHER";
  recipientName: string;
  phone: string;
  addressLine1: string;
  addressLine2: string | null;
  landmark: string | null;
  city: string;
  state: string;
  pincode: string;
  latitude: string | null;
  longitude: string | null;
  isDefault: boolean;
}

export interface LoyaltyTransaction {
  id: string;
  type: string;
  points: number;
  balanceAfter: number;
  referenceType: string | null;
  note: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export interface ReferralInfo {
  code: string;
  bonusPoints: number;
  pointsEarned: number;
  friends: Array<{ name: string; joinedAt: string; hasOrdered: boolean }>;
}

// ------------------------------------------------------------------- catalogue

export interface CategoryRef {
  id: string;
  name: string;
  slug: string;
}

export interface CategoryNode extends CategoryRef {
  parentId: string | null;
  catalogType: CatalogType;
  description: string | null;
  imageUrl: string | null;
  bannerUrl: string | null;
  displayOrder: number;
  isActive: boolean;
  showOnHome: boolean;
  productCount: number;
  children: CategoryNode[];
}

export interface ProductListItem {
  id: string;
  name: string;
  slug: string;
  catalogType: CatalogType;
  dietType: DietType;
  shortDescription: string | null;
  category: CategoryRef;
  imageUrl: string | null;
  priceFrom: string | null;
  mrp: string | null;
  sellingPrice: string | null;
  defaultVariantId: string | null;
  variantCount: number;
  isCustomCake: boolean;
  prepTimeMinutes: number;
  isFeatured: boolean;
  isRecommended: boolean;
  rating: { average: number; count: number };
  tags: string[];
}

export interface Variant {
  id: string;
  name: string;
  sku: string;
  barcode: string | null;
  mrp: string;
  sellingPrice: string;
  discountPercent: number;
  weightGrams: number | null;
  servesPeople: number | null;
  isDefault: boolean;
  isActive: boolean;
}

export interface Addon {
  id: string;
  groupName: string | null;
  name: string;
  price: string;
  dietType: DietType;
  maxQuantity: number;
  isActive: boolean;
}

export type Availability = { available: true } | { available: false; reason: AvailabilityReason; availableAgainAt?: string };

export interface ProductDetail {
  id: string;
  name: string;
  slug: string;
  catalogType: CatalogType;
  category: CategoryRef & { parentId: string | null };
  shortDescription: string | null;
  description: string | null;
  dietType: DietType;
  hsnCode: string | null;
  taxRate: { id: string; name: string; rate: string } | null;
  prepTimeMinutes: number;
  isCustomCake: boolean;
  advanceOrderHours: number;
  maxQtyPerOrder: number | null;
  tags: string[];
  isFeatured: boolean;
  isRecommended: boolean;
  rating: { average: number; count: number };
  images: Array<{ id: string; url: string; altText: string | null; isPrimary: boolean; displayOrder: number }>;
  variants: Variant[];
  addons: Addon[];
  availability: Availability;
  metaTitle: string | null;
  metaDescription: string | null;
}

export type CakeOptionType = "FLAVOUR" | "WEIGHT" | "EGG_PREFERENCE" | "SHAPE" | "DESIGN";
export interface CakeOption {
  id: string;
  type: CakeOptionType;
  name: string;
  value: string | null;
  weightKg: string | null;
  priceAdjustment: string;
  pricePerKg: string | null;
  imageUrl: string | null;
  isActive: boolean;
  displayOrder: number;
}
export type CakeOptions = Partial<Record<CakeOptionType, CakeOption[]>>;

export interface Banner {
  id: string;
  title: string;
  subtitle: string | null;
  imageUrl: string;
  mobileImageUrl: string | null;
  placement: "HOME_HERO" | "HOME_STRIP" | "CATEGORY" | "FESTIVAL";
  linkType: "PRODUCT" | "CATEGORY" | "COUPON" | "URL" | null;
  linkValue: string | null;
  startsAt: string | null;
  endsAt: string | null;
  displayOrder: number;
}

export interface Offer {
  code: string;
  title: string;
  description: string | null;
  discountType: "PERCENTAGE" | "FIXED";
  discountValue: string;
  maxDiscount: string | null;
  minOrderValue: string;
  expiresAt: string;
}

export interface HomeFeed {
  banners: { hero: Banner[]; strip: Banner[]; festival: Banner[] };
  categories: { food: HomeCategory[]; bakery: HomeCategory[] };
  featured: ProductListItem[];
  bestSellers: ProductListItem[];
  popular: ProductListItem[];
  newArrivals: ProductListItem[];
  recommended: ProductListItem[];
  festivalOffers: Offer[];
}
export interface HomeCategory {
  id: string;
  name: string;
  slug: string;
  catalogType: CatalogType;
  imageUrl: string | null;
}

export interface Review {
  id: string;
  rating: number;
  title: string | null;
  comment: string | null;
  imageUrls: string[];
  adminReply: string | null;
  createdAt: string;
  customerName: string;
  verifiedPurchase: boolean;
}

export type WishlistItem = ProductListItem & { addedAt: string };
