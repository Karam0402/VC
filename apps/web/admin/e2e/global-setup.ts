import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { apiCall, login, OWNER, type Fixture } from "./fixtures";

/** A real catalogue item, store set-up and one cash-on-delivery order from a customer, made through the API. */
export default async function globalSetup() {
  const token = await login(OWNER.email, OWNER.password);
  type Cat = { id: string; name: string; catalogType: string; children: Cat[] };
  const flat = (n: Cat[]): Cat[] => n.flatMap((c) => [c, ...flat(c.children)]);
  const cats = flat((await apiCall<{ data: Cat[] }>("/admin/categories", { token })).data);
  const birthday = cats.find((c) => c.name === "Birthday Cakes")!;

  const product = (
    await apiCall<{ data: { id: string; variants: Array<{ id: string }> } }>("/admin/products", {
      token,
      body: { categoryId: birthday.id, name: "Black Forest Cake", dietType: "EGG", variants: [{ name: "500 g", sku: "ADM-BF-H", mrp: "550.00", sellingPrice: "520.00", weightGrams: 500 }] },
    })
  ).data;

  await apiCall("/admin/store", { method: "PATCH", token, body: { latitude: 18.5204, longitude: 73.8567, acceptsOnlineOrders: true, deliveryEnabled: true, pickupEnabled: true, deliveryRadiusKm: 10, minOrderValue: "100.00", freeDeliveryAbove: null, pickupLeadMinutes: 0 } });
  await apiCall("/admin/store/hours", { method: "PUT", token, body: { days: [0, 1, 2, 3, 4, 5, 6].map((d) => ({ dayOfWeek: d, opensAt: "00:00", closesAt: "23:59" })) } });
  await apiCall("/admin/store/delivery-rules", { token, body: { maxDistanceKm: 5, charge: "40.00" } });

  const phone = `9${String(Math.floor(Math.random() * 1e9)).padStart(9, "0")}`;
  const customer = { email: `riya${Date.now()}@e2e.local`, password: "Customer1pass", name: "Riya Sharma" };
  await apiCall("/auth/register", { body: { fullName: customer.name, email: customer.email, phone, password: customer.password } });
  const ct = await login(customer.email, customer.password);
  const me = await apiCall<{ data: { id: string } }>("/me", { token: ct });
  const addressId = (
    await apiCall<{ data: { id: string } }>("/me/addresses", {
      token: ct,
      body: { recipientName: "Riya Sharma", phone, addressLine1: "12 FC Road", city: "Pune", state: "Maharashtra", pincode: "411004", latitude: 18.5236, longitude: 73.8478 },
    })
  ).data.id;
  await apiCall("/cart/items", { token: ct, body: { variantId: product.variants[0]!.id, quantity: 1 } });
  const placed = await apiCall<{ data: { order: { id: string; orderNumber: string } } }>("/orders", {
    token: ct,
    headers: { "Idempotency-Key": randomUUID() },
    body: { checkout: { fulfillmentType: "DELIVERY", addressId, notes: "Please write Happy Birthday" }, paymentMethod: "COD" },
  });

  const data: Fixture = { customer: { id: me.data.id, ...customer }, orderId: placed.data.order.id, orderNumber: placed.data.order.orderNumber, productId: product.id };
  writeFileSync("e2e/.fixture.json", JSON.stringify(data, null, 2));
}
