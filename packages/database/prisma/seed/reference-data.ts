/**
 * Reference / configuration data the business starts with. Everything here is
 * editable from the admin dashboard afterwards. No sample products, orders or
 * customers are seeded: production modules only ever show real data.
 */
import type { CakeOptionType, CatalogType, KitchenStation } from "../../src/generated/prisma/client";

export const TAX_RATES = [
  { name: "GST 0%", rate: "0" },
  { name: "GST 5%", rate: "5" }, // restaurant service & most bakery items
  { name: "GST 12%", rate: "12" },
  { name: "GST 18%", rate: "18" }, // cakes, pastries, chocolates (HSN 1905/1806)
] as const;

export interface CategorySeed {
  name: string;
  catalogType: CatalogType;
  station: KitchenStation;
}

export const CATEGORIES: CategorySeed[] = [
  ...["Pizza", "Burger", "Sandwich", "Pasta", "Momos", "Chinese Food", "Snacks", "Fast Food", "Combos"].map(
    (name) => ({ name, catalogType: "FOOD" as const, station: "FOOD_KITCHEN" as const }),
  ),
  { name: "Beverages", catalogType: "FOOD", station: "BEVERAGE" },
  ...[
    "Birthday Cakes", "Designer Cakes", "Pastries", "Cupcakes", "Cookies", "Biscuits",
    "Bread", "Chocolates", "Donuts", "Dry Cakes", "Custom Cakes",
  ].map((name) => ({ name, catalogType: "BAKERY" as const, station: "BAKERY" as const })),
];

export const CAKE_OPTIONS: { type: CakeOptionType; name: string; value?: string; weightKg?: string }[] = [
  ...["Chocolate", "Black Forest", "White Forest", "Pineapple", "Butterscotch", "Red Velvet", "Chocolate Truffle", "Fresh Fruit", "Vanilla", "Strawberry"].map(
    (name) => ({ type: "FLAVOUR" as const, name }),
  ),
  ...["0.5", "1", "1.5", "2", "3", "4", "5"].map((w) => ({
    type: "WEIGHT" as const,
    name: `${w} kg`,
    value: w,
    weightKg: w,
  })),
  { type: "EGG_PREFERENCE", name: "With Egg", value: "EGG" },
  { type: "EGG_PREFERENCE", name: "Eggless", value: "EGGLESS" },
  ...["Round", "Square", "Heart", "Rectangle", "Number", "Custom Shape"].map((name) => ({ type: "SHAPE" as const, name })),
  ...["Classic", "Photo Cake", "Fondant Theme", "Floral Cream", "Multi Tier", "Reference Image"].map((name) => ({
    type: "DESIGN" as const,
    name,
  })),
];

export const EXPENSE_CATEGORIES = [
  "Rent", "Electricity", "Gas / LPG", "Water", "Salaries", "Packaging", "Repairs & Maintenance",
  "Marketing", "Delivery", "Internet & Software", "Bank Charges", "Miscellaneous",
];

export const DELIVERY_SLOTS = [
  { label: "10 AM - 12 PM", startsAt: "10:00", endsAt: "12:00" },
  { label: "12 PM - 3 PM", startsAt: "12:00", endsAt: "15:00" },
  { label: "3 PM - 6 PM", startsAt: "15:00", endsAt: "18:00" },
  { label: "6 PM - 9 PM", startsAt: "18:00", endsAt: "21:00" },
  { label: "Midnight (11:30 PM - 12:30 AM)", startsAt: "23:30", endsAt: "00:30" },
];
