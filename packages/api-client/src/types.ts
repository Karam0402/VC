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
  promoOptIn: boolean;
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

// -------------------------------------------------------------------- commerce

export interface CakeChoice {
  flavourId: string;
  weightId: string;
  eggPreferenceId?: string;
  shapeId?: string;
  designId?: string;
  messageOnCake?: string;
  referenceImageUrl?: string;
  instructions?: string;
}

export interface CartLine {
  id: string;
  productId: string;
  productName: string;
  productSlug: string;
  imageUrl: string | null;
  dietType: DietType;
  variantId: string;
  variantName: string;
  quantity: number;
  unitPrice: string;
  addons: Array<{ addonId: string; name: string; unitPrice: string; quantity: number }>;
  cake: { flavour: string; weightKg: string; isEggless: boolean; shape: string; design: string | null; messageOnCake: string | null; customizationCharge: string } | null;
  notes: string | null;
  unitTotal: string;
  lineTotal: string;
}

export interface LineIssue {
  itemId: string;
  code: string;
  message: string;
}

export interface Cart {
  cartToken: string | null;
  items: CartLine[];
  issues: LineIssue[];
  coupon: { code: string; applied: boolean; message: string | null } | null;
  itemCount: number;
  totals: { subtotal: string; discount: string; tax: string; roundOff: string; total: string; taxIncluded: boolean; note: string } | null;
}

export type FulfillmentType = "DELIVERY" | "PICKUP";
export type OrderStatus = "PENDING_PAYMENT" | "PLACED" | "CONFIRMED" | "ACCEPTED" | "PREPARING" | "READY_FOR_PICKUP" | "OUT_FOR_DELIVERY" | "DELIVERED" | "CANCELLED";
export type PaymentStatus = "UNPAID" | "PENDING" | "PAID" | "PARTIALLY_REFUNDED" | "REFUNDED" | "FAILED";

export interface CheckoutInput {
  fulfillmentType: FulfillmentType;
  addressId?: string;
  scheduledDate?: string;
  slotId?: string;
  couponCode?: string;
  loyaltyPoints?: number;
  notes?: string;
}

export interface CheckoutQuote {
  items: CartLine[];
  issues: LineIssue[];
  blockers: string[];
  canPlaceOrder: boolean;
  fulfillment: { type: FulfillmentType; addressId: string | null; distanceKm: number | null };
  schedule: { scheduledFor: string | null; slot: { id: string; label: string } | null };
  coupon: { code: string; applied: boolean; message: string | null } | null;
  loyalty: { balance: number; pointValue: string; pointsUsed: number; enabled: boolean };
  payment: { online: boolean; cod: boolean; razorpayKeyId: string | null };
  totals: {
    subtotal: string;
    couponDiscount: string;
    loyaltyDiscount: string;
    customizationCharge: string;
    taxable: string;
    cgst: string;
    sgst: string;
    igst: string;
    tax: string;
    deliveryCharge: string;
    slotCharge: string;
    roundOff: string;
    total: string;
  };
}

export interface PaymentHandoff {
  provider: "RAZORPAY";
  keyId: string;
  razorpayOrderId: string;
  /** Paise, as Razorpay Checkout expects. */
  amount: number;
  currency: string;
  orderNumber: string;
}

export interface OrderItem {
  id: string;
  productVariantId: string;
  productName: string;
  variantName: string;
  quantity: number;
  unitPrice: string;
  addons: Array<{ name: string; unitPrice: string; quantity: number }>;
  cake: { flavour: string; weightKg: string; isEggless: boolean; shape: string | null; design: string | null; messageOnCake: string | null; referenceImageUrl: string | null; instructions: string | null } | null;
  notes: string | null;
  lineTotal: string;
}

export interface Order {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  paymentProvider: "RAZORPAY" | "CASH_ON_DELIVERY" | string;
  fulfillmentType: FulfillmentType;
  channel: string;
  deliveryAddress: { recipientName: string; phone: string; addressLine1: string; addressLine2: string | null; landmark: string | null; city: string; state: string; pincode: string } | null;
  scheduledFor: string | null;
  slot: string | null;
  couponCode: string | null;
  notes: string | null;
  items: OrderItem[];
  totals: { subtotal: string; couponDiscount: string; loyaltyDiscount: string; taxable: string; cgst: string; sgst: string; igst: string; tax: string; deliveryCharge: string; roundOff: string; total: string; paid: string; refunded: string };
  loyalty: { redeemed: number; earned: number };
  tracking: { steps: Array<{ status: OrderStatus; at: string | null; done: boolean }>; cancelled: { at: string; reason: string | null; by: string | null } | null };
  deliveryPartner: { name: string; phone: string | null } | null;
  canCancel: boolean;
  canPay: boolean;
  invoice: { number: string; issuedAt: string } | null;
  refunds: Array<{ amount: string; status: string; reason: string; createdAt: string }>;
  placedAt: string | null;
  createdAt: string;
}

export interface OrderSummary {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  fulfillmentType: FulfillmentType;
  total: string;
  itemCount: number;
  summary: string;
  scheduledFor: string | null;
  createdAt: string;
}

export interface StoreInfo {
  name: string;
  branch: { name: string; addressLine1: string; city: string; state: string; pincode: string; phone: string | null; latitude: string | null; longitude: string | null };
  openNow: boolean;
  hours: Array<{ dayOfWeek: number; opensAt: string; closesAt: string; isClosed: boolean }>;
  acceptsOnlineOrders: boolean;
  delivery: { enabled: boolean; radiusKm: string; freeDeliveryAbove: string | null };
  pickup: { enabled: boolean; leadMinutes: number };
  minOrderValue: string;
  loyalty: { pointValue: string; pointsPerRupee: number };
  contact: { phone: string | null; whatsapp: string | null; email: string | null };
}

export interface SlotView {
  id: string;
  label: string;
  startsAt: string;
  endsAt: string;
  extraCharge: string;
  available: boolean;
  reason?: "FULL" | "TOO_SOON" | "CLOSED";
}

export interface SlotDay {
  date: string;
  slots: SlotView[];
}

export interface AppNotification {
  id: string;
  type: string;
  title: string;
  body: string;
  data: Record<string, unknown> | null;
  readAt: string | null;
  createdAt: string;
}
