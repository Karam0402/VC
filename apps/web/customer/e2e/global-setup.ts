import { writeFileSync } from "node:fs";
import { apiCall, ownerToken, type Catalogue } from "./fixtures";

/** Create a small real catalogue through the admin API (the database was just reset and seeded). */
export default async function globalSetup() {
  const token = await ownerToken();
  type Cat = { id: string; slug: string; name: string; catalogType: string; children: Cat[] };
  const cats = (await apiCall<{ data: Cat[] }>("/admin/categories", { token })).data;
  const flat = (n: Cat[]): Cat[] => n.flatMap((c) => [c, ...flat(c.children)]);
  const all = flat(cats);
  const birthday = all.find((c) => c.name === "Birthday Cakes")!;
  const custom = all.find((c) => c.name === "Custom Cakes")!;
  const snacks = all.find((c) => c.catalogType === "FOOD")!;
  await apiCall(`/admin/categories/${birthday.id}`, { method: "PATCH", token, body: { showOnHome: true } });

  const product = (body: Record<string, unknown>) => apiCall<{ data: { id: string; slug: string } }>("/admin/products", { token, body }).then((r) => r.data);
  const cake = await product({
    categoryId: birthday.id,
    name: "Chocolate Truffle Cake",
    shortDescription: "Dark chocolate sponge layered with silky truffle ganache.",
    description: "Made fresh every morning with Belgian dark chocolate.",
    dietType: "EGG",
    isFeatured: true,
    variants: [
      { name: "500 g", sku: "E2E-TRUF-H", mrp: "650.00", sellingPrice: "599.00", weightGrams: 500, servesPeople: 4 },
      { name: "1 kg", sku: "E2E-TRUF-F", mrp: "1199.00", sellingPrice: "1099.00", weightGrams: 1000, servesPeople: 8, isDefault: true },
    ],
    addons: [
      { groupName: "Extras", name: "Candles", price: "20.00", maxQuantity: 1 },
      { groupName: "Extras", name: "Gift card", price: "50.00", maxQuantity: 3 },
    ],
  });
  await product({ categoryId: birthday.id, name: "Pineapple Delight Cake", dietType: "VEG", isRecommended: true, variants: [{ name: "500 g", sku: "E2E-PINE", mrp: "450.00", sellingPrice: "450.00" }] });
  const samosa = await product({ categoryId: snacks.id, name: "Punjabi Samosa", dietType: "VEG", variants: [{ name: "2 pcs", sku: "E2E-SAM", mrp: "40.00", sellingPrice: "40.00" }] });
  const customCake = await product({
    categoryId: custom.id,
    name: "Build Your Own Cake",
    isCustomCake: true,
    advanceOrderHours: 24,
    dietType: "EGG",
    variants: [{ name: "Per kg", sku: "E2E-CUSTOM", mrp: "900.00", sellingPrice: "900.00", weightGrams: 1000 }],
  });

  // Price some cake options (the seed creates them at ₹0).
  type Opt = { id: string; name: string };
  const opts = (await apiCall<{ data: Record<string, Opt[]> }>("/cake-options")).data;
  const priced: Record<string, Record<string, unknown>> = {
    "Red Velvet": { pricePerKg: "1200.00" },
    Eggless: { priceAdjustment: "60.00" },
    Heart: { priceAdjustment: "100.00" },
    "Photo Cake": { priceAdjustment: "250.00" },
  };
  for (const list of Object.values(opts)) for (const o of list) if (priced[o.name]) await apiCall(`/admin/cake-options/${o.id}`, { method: "PATCH", token, body: priced[o.name] });

  // Store set-up for ordering: Pune branch, open all day (so tests don't depend on the clock), ₹40 delivery within 5 km.
  await apiCall("/admin/store", { method: "PATCH", token, body: { latitude: 18.5204, longitude: 73.8567, acceptsOnlineOrders: true, deliveryEnabled: true, pickupEnabled: true, deliveryRadiusKm: 10, minOrderValue: "100.00", freeDeliveryAbove: "2000.00", pickupLeadMinutes: 0 } });
  await apiCall("/admin/store/hours", { method: "PUT", token, body: { days: [0, 1, 2, 3, 4, 5, 6].map((d) => ({ dayOfWeek: d, opensAt: "00:00", closesAt: "23:59" })) } });
  await apiCall("/admin/store/delivery-rules", { token, body: { maxDistanceKm: 5, charge: "40.00" } });
  const now = Date.now();
  await apiCall("/admin/coupons", { token, body: { code: "E2E50", title: "₹50 off", discountType: "FIXED", discountValue: "50.00", minOrderValue: "300.00", startsAt: new Date(now - 60_000).toISOString(), expiresAt: new Date(now + 7 * 86_400_000).toISOString(), usageLimitPerUser: null } });

  const data: Catalogue = { cakeSlug: cake.slug, cakeId: cake.id, samosaSlug: samosa.slug, customCakeSlug: customCake.slug, bakeryCategorySlug: birthday.slug };
  writeFileSync("e2e/.catalogue.json", JSON.stringify(data, null, 2));
}
