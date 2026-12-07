import { PERMISSIONS as P } from "@erp/shared-types";

export interface NavItem {
  href: string;
  label: string;
  /** Shown when the user has any of these ("*": every signed-in staff member). */
  any: string[];
  group: string;
}

/** Menu, filtered by the signed-in user's permissions. The API enforces the same rules independently. */
export const NAV: NavItem[] = [
  { href: "/", label: "Overview", any: [P.DASHBOARD_VIEW], group: "" },
  { href: "/pos", label: "Point of sale", any: [P.POS_ACCESS], group: "Sales" },
  { href: "/orders", label: "Orders", any: [P.ORDERS_VIEW], group: "Sales" },
  { href: "/customers", label: "Customers", any: [P.CUSTOMERS_VIEW], group: "Sales" },
  { href: "/coupons", label: "Coupons", any: [P.COUPONS_MANAGE], group: "Sales" },
  { href: "/kitchen", label: "Kitchen display", any: [P.KITCHEN_VIEW], group: "Kitchen & stock" },
  { href: "/production", label: "Production", any: [P.PRODUCTION_VIEW], group: "Kitchen & stock" },
  { href: "/inventory", label: "Stock", any: [P.INVENTORY_VIEW], group: "Kitchen & stock" },
  { href: "/purchases", label: "Purchasing", any: [P.PURCHASES_VIEW], group: "Kitchen & stock" },
  { href: "/my-day", label: "My day", any: ["*"], group: "Team" },
  { href: "/staff", label: "Staff", any: [P.STAFF_VIEW, P.TASKS_MANAGE], group: "Team" },
  { href: "/reports", label: "Reports", any: [P.REPORTS_VIEW], group: "Business" },
  { href: "/expenses", label: "Expenses", any: [P.EXPENSES_MANAGE], group: "Business" },
  { href: "/notifications", label: "Notifications", any: [P.NOTIFICATIONS_MANAGE], group: "Business" },
  { href: "/products", label: "Products", any: [P.PRODUCTS_VIEW], group: "Catalogue" },
  { href: "/categories", label: "Categories", any: [P.PRODUCTS_VIEW, P.CATEGORIES_MANAGE], group: "Catalogue" },
  { href: "/cake-options", label: "Cake options", any: [P.CAKE_OPTIONS_MANAGE], group: "Catalogue" },
  { href: "/banners", label: "Banners", any: [P.BANNERS_MANAGE], group: "Catalogue" },
  { href: "/reviews", label: "Reviews", any: [P.REVIEWS_MODERATE], group: "Catalogue" },
  { href: "/store", label: "Store & delivery", any: [P.SETTINGS_VIEW], group: "Settings" },
  { href: "/settings", label: "Business details", any: [P.SETTINGS_VIEW], group: "Settings" },
  { href: "/roles", label: "Roles & permissions", any: [P.ROLES_MANAGE], group: "Settings" },
];

export function allowed(item: Pick<NavItem, "any">, perms: ReadonlySet<string>): boolean {
  return item.any.some((p) => p === "*" || perms.has(p));
}
