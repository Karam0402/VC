/**
 * Permission catalogue. Codes are `<module>.<action>` and are the single source
 * of truth for: the `permissions` table (seeded), API guards
 * (`@RequirePermissions('orders.update_status')`) and UI menu visibility.
 */
export const PERMISSIONS = {
  // dashboard & reports
  DASHBOARD_VIEW: "dashboard.view",
  REPORTS_VIEW: "reports.view",
  REPORTS_FINANCIAL: "reports.financial",
  REPORTS_EXPORT: "reports.export",
  // catalogue
  PRODUCTS_VIEW: "products.view",
  PRODUCTS_CREATE: "products.create",
  PRODUCTS_UPDATE: "products.update",
  PRODUCTS_DELETE: "products.delete",
  PRODUCTS_PRICE: "products.price",
  CATEGORIES_MANAGE: "categories.manage",
  CAKE_OPTIONS_MANAGE: "cake_options.manage",
  BANNERS_MANAGE: "banners.manage",
  REVIEWS_MODERATE: "reviews.moderate",
  // orders & customers
  ORDERS_VIEW: "orders.view",
  ORDERS_UPDATE_STATUS: "orders.update_status",
  ORDERS_ASSIGN: "orders.assign",
  ORDERS_CANCEL: "orders.cancel",
  ORDERS_REFUND: "orders.refund",
  CUSTOMERS_VIEW: "customers.view",
  CUSTOMERS_MANAGE: "customers.manage",
  COUPONS_MANAGE: "coupons.manage",
  // POS
  POS_ACCESS: "pos.access",
  POS_DISCOUNT: "pos.discount",
  POS_CANCEL_BILL: "pos.cancel_bill",
  POS_REFUND: "pos.refund",
  POS_SESSION_CLOSE: "pos.session_close",
  POS_CASH_MOVEMENT: "pos.cash_movement",
  // kitchen & production
  KITCHEN_VIEW: "kitchen.view",
  KITCHEN_UPDATE: "kitchen.update",
  PRODUCTION_VIEW: "production.view",
  PRODUCTION_MANAGE: "production.manage",
  PRODUCTION_RECORD_USAGE: "production.record_usage",
  PRODUCTION_QUALITY_CHECK: "production.quality_check",
  RECIPES_MANAGE: "recipes.manage",
  // inventory & purchasing
  INVENTORY_VIEW: "inventory.view",
  INVENTORY_ADJUST: "inventory.adjust",
  INVENTORY_TRANSFER: "inventory.transfer",
  INVENTORY_WASTAGE: "inventory.wastage",
  PURCHASES_VIEW: "purchases.view",
  PURCHASES_MANAGE: "purchases.manage",
  SUPPLIERS_MANAGE: "suppliers.manage",
  SUPPLIER_PAYMENTS: "suppliers.payments",
  EXPENSES_MANAGE: "expenses.manage",
  // staff
  STAFF_VIEW: "staff.view",
  STAFF_MANAGE: "staff.manage",
  SHIFTS_MANAGE: "shifts.manage",
  ATTENDANCE_MANAGE: "attendance.manage",
  TASKS_VIEW_OWN: "tasks.view_own",
  TASKS_MANAGE: "tasks.manage",
  // administration
  ROLES_MANAGE: "roles.manage",
  SETTINGS_VIEW: "settings.view",
  SETTINGS_MANAGE: "settings.manage",
  NOTIFICATIONS_MANAGE: "notifications.manage",
  AUDIT_LOGS_VIEW: "audit_logs.view",
} as const;

export type PermissionCode = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export const ALL_PERMISSIONS: readonly PermissionCode[] = Object.values(PERMISSIONS);

export function permissionModule(code: PermissionCode): string {
  return code.split(".")[0] as string;
}

const P = PERMISSIONS;

export const SYSTEM_ROLES = {
  OWNER: "OWNER",
  ADMIN: "ADMIN",
  STORE_MANAGER: "STORE_MANAGER",
  CASHIER: "CASHIER",
  KITCHEN_STAFF: "KITCHEN_STAFF",
  BAKERY_STAFF: "BAKERY_STAFF",
  INVENTORY_MANAGER: "INVENTORY_MANAGER",
  ORDER_MANAGER: "ORDER_MANAGER",
  CUSTOMER: "CUSTOMER",
} as const;

export type SystemRoleCode = (typeof SYSTEM_ROLES)[keyof typeof SYSTEM_ROLES];

export interface RoleDefinition {
  code: SystemRoleCode;
  name: string;
  description: string;
  permissions: readonly PermissionCode[];
}

/**
 * Default permission sets. Admin can edit role permissions and create custom
 * roles at runtime; these are only the seeded starting point.
 */
export const DEFAULT_ROLES: readonly RoleDefinition[] = [
  {
    code: "OWNER",
    name: "Owner",
    description: "Full access to every module, including roles and settings",
    permissions: ALL_PERMISSIONS,
  },
  {
    code: "ADMIN",
    name: "Admin",
    description: "Full business access except role management",
    permissions: ALL_PERMISSIONS.filter((p) => p !== P.ROLES_MANAGE),
  },
  {
    code: "STORE_MANAGER",
    name: "Store Manager",
    description: "Runs daily store operations, approves cancellations and closes cash",
    permissions: [
      P.DASHBOARD_VIEW, P.REPORTS_VIEW, P.REPORTS_EXPORT,
      P.PRODUCTS_VIEW, P.PRODUCTS_UPDATE, P.CATEGORIES_MANAGE, P.BANNERS_MANAGE, P.REVIEWS_MODERATE,
      P.ORDERS_VIEW, P.ORDERS_UPDATE_STATUS, P.ORDERS_ASSIGN, P.ORDERS_CANCEL, P.ORDERS_REFUND,
      P.CUSTOMERS_VIEW, P.CUSTOMERS_MANAGE, P.COUPONS_MANAGE,
      P.POS_ACCESS, P.POS_DISCOUNT, P.POS_CANCEL_BILL, P.POS_REFUND, P.POS_SESSION_CLOSE, P.POS_CASH_MOVEMENT,
      P.KITCHEN_VIEW, P.KITCHEN_UPDATE,
      P.PRODUCTION_VIEW, P.PRODUCTION_MANAGE, P.PRODUCTION_QUALITY_CHECK,
      P.INVENTORY_VIEW, P.INVENTORY_ADJUST, P.INVENTORY_WASTAGE, P.PURCHASES_VIEW,
      P.EXPENSES_MANAGE,
      P.STAFF_VIEW, P.SHIFTS_MANAGE, P.ATTENDANCE_MANAGE, P.TASKS_VIEW_OWN, P.TASKS_MANAGE,
      P.SETTINGS_VIEW,
    ],
  },
  {
    code: "CASHIER",
    name: "Cashier",
    description: "POS billing, walk-in customers and pickup hand-over",
    permissions: [
      P.POS_ACCESS, P.POS_SESSION_CLOSE, P.PRODUCTS_VIEW, P.CUSTOMERS_VIEW,
      P.ORDERS_VIEW, P.ORDERS_UPDATE_STATUS, P.TASKS_VIEW_OWN,
    ],
  },
  {
    code: "KITCHEN_STAFF",
    name: "Kitchen Staff",
    description: "Food kitchen display and preparation status",
    permissions: [P.KITCHEN_VIEW, P.KITCHEN_UPDATE, P.PRODUCTS_VIEW, P.TASKS_VIEW_OWN],
  },
  {
    code: "BAKERY_STAFF",
    name: "Bakery Staff",
    description: "Bakery production queue, ingredient usage and wastage",
    permissions: [
      P.KITCHEN_VIEW, P.KITCHEN_UPDATE, P.PRODUCTION_VIEW, P.PRODUCTION_RECORD_USAGE,
      P.INVENTORY_VIEW, P.INVENTORY_WASTAGE, P.PRODUCTS_VIEW, P.TASKS_VIEW_OWN,
    ],
  },
  {
    code: "INVENTORY_MANAGER",
    name: "Inventory Manager",
    description: "Stock, purchasing, suppliers, recipes and expiry",
    permissions: [
      P.INVENTORY_VIEW, P.INVENTORY_ADJUST, P.INVENTORY_TRANSFER, P.INVENTORY_WASTAGE,
      P.PURCHASES_VIEW, P.PURCHASES_MANAGE, P.SUPPLIERS_MANAGE, P.SUPPLIER_PAYMENTS,
      P.RECIPES_MANAGE, P.PRODUCTION_VIEW, P.PRODUCTS_VIEW, P.REPORTS_VIEW, P.TASKS_VIEW_OWN,
    ],
  },
  {
    code: "ORDER_MANAGER",
    name: "Order Manager",
    description: "Online order queue, assignment, delivery and customer contact",
    permissions: [
      P.ORDERS_VIEW, P.ORDERS_UPDATE_STATUS, P.ORDERS_ASSIGN, P.ORDERS_CANCEL,
      P.CUSTOMERS_VIEW, P.KITCHEN_VIEW, P.PRODUCTS_VIEW, P.TASKS_VIEW_OWN,
    ],
  },
  {
    code: "CUSTOMER",
    name: "Customer",
    description: "Storefront account. Access is limited to the customer's own data by ownership checks",
    permissions: [],
  },
];

export function hasPermission(
  granted: ReadonlySet<string> | readonly string[],
  required: PermissionCode | readonly PermissionCode[],
): boolean {
  const set = granted instanceof Set ? granted : new Set(granted);
  const list = Array.isArray(required) ? required : [required];
  return list.every((p) => set.has(p));
}
