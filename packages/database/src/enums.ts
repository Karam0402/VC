// Allowed values for the status/type columns. SQL Server has no enum type, so these
// columns are NVARCHAR in the database and these objects keep the TypeScript types.
// Generated from the former Postgres enums; keep in step with prisma/schema.prisma.

export const UserType = {
  CUSTOMER: "CUSTOMER",
  STAFF: "STAFF",
  ADMIN: "ADMIN",
} as const;
export type UserType = (typeof UserType)[keyof typeof UserType];

export const AccountStatus = {
  ACTIVE: "ACTIVE",
  SUSPENDED: "SUSPENDED",
  BLOCKED: "BLOCKED",
} as const;
export type AccountStatus = (typeof AccountStatus)[keyof typeof AccountStatus];

export const AuthProvider = {
  PASSWORD: "PASSWORD",
  PHONE_OTP: "PHONE_OTP",
  GOOGLE: "GOOGLE",
} as const;
export type AuthProvider = (typeof AuthProvider)[keyof typeof AuthProvider];

export const OtpPurpose = {
  LOGIN: "LOGIN",
  REGISTER: "REGISTER",
  RESET_PASSWORD: "RESET_PASSWORD",
  VERIFY_PHONE: "VERIFY_PHONE",
  VERIFY_EMAIL: "VERIFY_EMAIL",
} as const;
export type OtpPurpose = (typeof OtpPurpose)[keyof typeof OtpPurpose];

export const DevicePlatform = {
  WEB: "WEB",
  ANDROID: "ANDROID",
  IOS: "IOS",
} as const;
export type DevicePlatform = (typeof DevicePlatform)[keyof typeof DevicePlatform];

export const AddressLabel = {
  HOME: "HOME",
  WORK: "WORK",
  OTHER: "OTHER",
} as const;
export type AddressLabel = (typeof AddressLabel)[keyof typeof AddressLabel];

export const CatalogType = {
  FOOD: "FOOD",
  BAKERY: "BAKERY",
} as const;
export type CatalogType = (typeof CatalogType)[keyof typeof CatalogType];

export const DietType = {
  VEG: "VEG",
  EGG: "EGG",
  NON_VEG: "NON_VEG",
} as const;
export type DietType = (typeof DietType)[keyof typeof DietType];

export const KitchenStation = {
  FOOD_KITCHEN: "FOOD_KITCHEN",
  BAKERY: "BAKERY",
  BEVERAGE: "BEVERAGE",
  NONE: "NONE",
} as const;
export type KitchenStation = (typeof KitchenStation)[keyof typeof KitchenStation];

export const CakeOptionType = {
  FLAVOUR: "FLAVOUR",
  WEIGHT: "WEIGHT",
  EGG_PREFERENCE: "EGG_PREFERENCE",
  SHAPE: "SHAPE",
  DESIGN: "DESIGN",
} as const;
export type CakeOptionType = (typeof CakeOptionType)[keyof typeof CakeOptionType];

export const BannerPlacement = {
  HOME_HERO: "HOME_HERO",
  HOME_STRIP: "HOME_STRIP",
  CATEGORY: "CATEGORY",
  FESTIVAL: "FESTIVAL",
} as const;
export type BannerPlacement = (typeof BannerPlacement)[keyof typeof BannerPlacement];

export const OrderChannel = {
  WEB: "WEB",
  ANDROID: "ANDROID",
  IOS: "IOS",
  PHONE: "PHONE",
  WHATSAPP: "WHATSAPP",
} as const;
export type OrderChannel = (typeof OrderChannel)[keyof typeof OrderChannel];

export const FulfillmentType = {
  DELIVERY: "DELIVERY",
  PICKUP: "PICKUP",
} as const;
export type FulfillmentType = (typeof FulfillmentType)[keyof typeof FulfillmentType];

export const OrderStatus = {
  PENDING_PAYMENT: "PENDING_PAYMENT",
  PLACED: "PLACED",
  CONFIRMED: "CONFIRMED",
  ACCEPTED: "ACCEPTED",
  PREPARING: "PREPARING",
  READY_FOR_PICKUP: "READY_FOR_PICKUP",
  OUT_FOR_DELIVERY: "OUT_FOR_DELIVERY",
  DELIVERED: "DELIVERED",
  CANCELLED: "CANCELLED",
} as const;
export type OrderStatus = (typeof OrderStatus)[keyof typeof OrderStatus];

export const PaymentStatus = {
  UNPAID: "UNPAID",
  PENDING: "PENDING",
  PAID: "PAID",
  PARTIALLY_REFUNDED: "PARTIALLY_REFUNDED",
  REFUNDED: "REFUNDED",
  FAILED: "FAILED",
} as const;
export type PaymentStatus = (typeof PaymentStatus)[keyof typeof PaymentStatus];

export const PaymentProvider = {
  RAZORPAY: "RAZORPAY",
  CASH_ON_DELIVERY: "CASH_ON_DELIVERY",
  STORE: "STORE",
} as const;
export type PaymentProvider = (typeof PaymentProvider)[keyof typeof PaymentProvider];

export const PaymentMethod = {
  UPI: "UPI",
  CARD: "CARD",
  NET_BANKING: "NET_BANKING",
  WALLET: "WALLET",
  CASH: "CASH",
  OTHER: "OTHER",
} as const;
export type PaymentMethod = (typeof PaymentMethod)[keyof typeof PaymentMethod];

export const PaymentTxnStatus = {
  CREATED: "CREATED",
  AUTHORIZED: "AUTHORIZED",
  CAPTURED: "CAPTURED",
  FAILED: "FAILED",
  REFUNDED: "REFUNDED",
} as const;
export type PaymentTxnStatus = (typeof PaymentTxnStatus)[keyof typeof PaymentTxnStatus];

export const RefundStatus = {
  REQUESTED: "REQUESTED",
  APPROVED: "APPROVED",
  PROCESSING: "PROCESSING",
  COMPLETED: "COMPLETED",
  REJECTED: "REJECTED",
  FAILED: "FAILED",
} as const;
export type RefundStatus = (typeof RefundStatus)[keyof typeof RefundStatus];

export const DiscountType = {
  PERCENTAGE: "PERCENTAGE",
  FIXED: "FIXED",
} as const;
export type DiscountType = (typeof DiscountType)[keyof typeof DiscountType];

export const CouponScope = {
  ORDER: "ORDER",
  PRODUCT: "PRODUCT",
  CATEGORY: "CATEGORY",
} as const;
export type CouponScope = (typeof CouponScope)[keyof typeof CouponScope];

export const InventoryItemKind = {
  FINISHED_PRODUCT: "FINISHED_PRODUCT",
  RAW_MATERIAL: "RAW_MATERIAL",
  PACKAGING: "PACKAGING",
} as const;
export type InventoryItemKind = (typeof InventoryItemKind)[keyof typeof InventoryItemKind];

export const MeasureUnit = {
  PIECE: "PIECE",
  GRAM: "GRAM",
  KILOGRAM: "KILOGRAM",
  MILLILITRE: "MILLILITRE",
  LITRE: "LITRE",
  PACKET: "PACKET",
  BOX: "BOX",
  DOZEN: "DOZEN",
} as const;
export type MeasureUnit = (typeof MeasureUnit)[keyof typeof MeasureUnit];

export const StockMovementType = {
  PURCHASE_RECEIPT: "PURCHASE_RECEIPT",
  PRODUCTION_OUTPUT: "PRODUCTION_OUTPUT",
  PRODUCTION_CONSUMPTION: "PRODUCTION_CONSUMPTION",
  SALE_ONLINE: "SALE_ONLINE",
  SALE_POS: "SALE_POS",
  SALE_RETURN: "SALE_RETURN",
  ORDER_CANCEL_REVERSAL: "ORDER_CANCEL_REVERSAL",
  ADJUSTMENT_IN: "ADJUSTMENT_IN",
  ADJUSTMENT_OUT: "ADJUSTMENT_OUT",
  TRANSFER_IN: "TRANSFER_IN",
  TRANSFER_OUT: "TRANSFER_OUT",
  WASTAGE: "WASTAGE",
  EXPIRED: "EXPIRED",
  OPENING_BALANCE: "OPENING_BALANCE",
} as const;
export type StockMovementType = (typeof StockMovementType)[keyof typeof StockMovementType];

export const StockTransferStatus = {
  DRAFT: "DRAFT",
  IN_TRANSIT: "IN_TRANSIT",
  RECEIVED: "RECEIVED",
  CANCELLED: "CANCELLED",
} as const;
export type StockTransferStatus = (typeof StockTransferStatus)[keyof typeof StockTransferStatus];

export const PurchaseOrderStatus = {
  DRAFT: "DRAFT",
  SENT: "SENT",
  PARTIALLY_RECEIVED: "PARTIALLY_RECEIVED",
  RECEIVED: "RECEIVED",
  CANCELLED: "CANCELLED",
} as const;
export type PurchaseOrderStatus = (typeof PurchaseOrderStatus)[keyof typeof PurchaseOrderStatus];

export const PurchaseInvoiceStatus = {
  UNPAID: "UNPAID",
  PARTIALLY_PAID: "PARTIALLY_PAID",
  PAID: "PAID",
  CANCELLED: "CANCELLED",
} as const;
export type PurchaseInvoiceStatus = (typeof PurchaseInvoiceStatus)[keyof typeof PurchaseInvoiceStatus];

export const ProductionStatus = {
  PLANNED: "PLANNED",
  IN_PROGRESS: "IN_PROGRESS",
  COMPLETED: "COMPLETED",
  QUALITY_CHECKED: "QUALITY_CHECKED",
  READY_FOR_SALE: "READY_FOR_SALE",
  CANCELLED: "CANCELLED",
} as const;
export type ProductionStatus = (typeof ProductionStatus)[keyof typeof ProductionStatus];

export const Priority = {
  LOW: "LOW",
  NORMAL: "NORMAL",
  HIGH: "HIGH",
  URGENT: "URGENT",
} as const;
export type Priority = (typeof Priority)[keyof typeof Priority];

export const WastageReason = {
  BURNT: "BURNT",
  DAMAGED: "DAMAGED",
  EXPIRED: "EXPIRED",
  QUALITY_REJECTED: "QUALITY_REJECTED",
  SPILLAGE: "SPILLAGE",
  OVER_PRODUCTION: "OVER_PRODUCTION",
  OTHER: "OTHER",
} as const;
export type WastageReason = (typeof WastageReason)[keyof typeof WastageReason];

export const KitchenTicketStatus = {
  QUEUED: "QUEUED",
  IN_PROGRESS: "IN_PROGRESS",
  READY: "READY",
  SERVED: "SERVED",
  CANCELLED: "CANCELLED",
} as const;
export type KitchenTicketStatus = (typeof KitchenTicketStatus)[keyof typeof KitchenTicketStatus];

export const PosSessionStatus = {
  OPEN: "OPEN",
  CLOSED: "CLOSED",
} as const;
export type PosSessionStatus = (typeof PosSessionStatus)[keyof typeof PosSessionStatus];

export const PosSaleStatus = {
  HELD: "HELD",
  COMPLETED: "COMPLETED",
  CANCELLED: "CANCELLED",
  REFUNDED: "REFUNDED",
} as const;
export type PosSaleStatus = (typeof PosSaleStatus)[keyof typeof PosSaleStatus];

export const CashMovementType = {
  OPENING_FLOAT: "OPENING_FLOAT",
  CASH_SALE: "CASH_SALE",
  CASH_REFUND: "CASH_REFUND",
  PAY_IN: "PAY_IN",
  PAY_OUT: "PAY_OUT",
  CLOSING_COUNT: "CLOSING_COUNT",
} as const;
export type CashMovementType = (typeof CashMovementType)[keyof typeof CashMovementType];

export const AttendanceStatus = {
  PRESENT: "PRESENT",
  ABSENT: "ABSENT",
  HALF_DAY: "HALF_DAY",
  LEAVE: "LEAVE",
  HOLIDAY: "HOLIDAY",
} as const;
export type AttendanceStatus = (typeof AttendanceStatus)[keyof typeof AttendanceStatus];

export const ShiftStatus = {
  SCHEDULED: "SCHEDULED",
  STARTED: "STARTED",
  COMPLETED: "COMPLETED",
  MISSED: "MISSED",
  CANCELLED: "CANCELLED",
} as const;
export type ShiftStatus = (typeof ShiftStatus)[keyof typeof ShiftStatus];

export const TaskStatus = {
  TODO: "TODO",
  IN_PROGRESS: "IN_PROGRESS",
  DONE: "DONE",
  CANCELLED: "CANCELLED",
} as const;
export type TaskStatus = (typeof TaskStatus)[keyof typeof TaskStatus];

export const NotificationChannel = {
  PUSH: "PUSH",
  EMAIL: "EMAIL",
  SMS: "SMS",
  WHATSAPP: "WHATSAPP",
  IN_APP: "IN_APP",
} as const;
export type NotificationChannel = (typeof NotificationChannel)[keyof typeof NotificationChannel];

export const NotificationStatus = {
  QUEUED: "QUEUED",
  SENT: "SENT",
  DELIVERED: "DELIVERED",
  READ: "READ",
  FAILED: "FAILED",
} as const;
export type NotificationStatus = (typeof NotificationStatus)[keyof typeof NotificationStatus];

export const ReviewStatus = {
  PENDING: "PENDING",
  APPROVED: "APPROVED",
  REJECTED: "REJECTED",
} as const;
export type ReviewStatus = (typeof ReviewStatus)[keyof typeof ReviewStatus];

export const LoyaltyTxnType = {
  EARN: "EARN",
  REDEEM: "REDEEM",
  EXPIRE: "EXPIRE",
  ADJUST: "ADJUST",
  REFERRAL_BONUS: "REFERRAL_BONUS",
} as const;
export type LoyaltyTxnType = (typeof LoyaltyTxnType)[keyof typeof LoyaltyTxnType];

export const InvoiceType = {
  ONLINE_ORDER: "ONLINE_ORDER",
  POS_SALE: "POS_SALE",
  CREDIT_NOTE: "CREDIT_NOTE",
} as const;
export type InvoiceType = (typeof InvoiceType)[keyof typeof InvoiceType];

export const DocumentType = {
  ORDER: "ORDER",
  POS_BILL: "POS_BILL",
  INVOICE: "INVOICE",
  CREDIT_NOTE: "CREDIT_NOTE",
  PURCHASE_ORDER: "PURCHASE_ORDER",
  GOODS_RECEIPT: "GOODS_RECEIPT",
  PRODUCTION_ORDER: "PRODUCTION_ORDER",
  STOCK_TRANSFER: "STOCK_TRANSFER",
} as const;
export type DocumentType = (typeof DocumentType)[keyof typeof DocumentType];
