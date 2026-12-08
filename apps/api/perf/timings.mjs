// Times the heaviest read endpoints against a running API (median of 3), e.g. on the perf database:
//   API=http://localhost:4300 EMAIL=owner@perf.local PASSWORD=OwnerPass1 node apps/api/perf/timings.mjs
const API = `${process.env.API ?? "http://localhost:4300"}/api/v1`;
const login = await fetch(`${API}/auth/login`, { method: "POST", headers: { "Content-Type": "application/json", "X-Client-Platform": "ANDROID" }, body: JSON.stringify({ email: process.env.EMAIL, password: process.env.PASSWORD }) });
if (!login.ok) throw new Error(`login ${login.status} ${await login.text()}`);
const token = (await login.json()).data.accessToken;
const day = (n) => new Date(Date.now() + 330 * 60_000 - n * 86_400_000).toISOString().slice(0, 10);
const year = `from=${day(364)}&to=${day(0)}`;
const month = `from=${day(29)}&to=${day(0)}`;
const week = `from=${day(6)}&to=${day(0)}`;
const customer = process.env.CUSTOMER_TOKEN;
const paths = [
  ["Overview, 30 days", `/admin/dashboard?${month}`],
  ["Orders list, first page", `/admin/orders?page=1&pageSize=25`],
  ["Orders search by number", `/admin/orders?q=ORD/PERF/11999`],
  ["Orders search by name", `/admin/orders?q=Customer 4321`],
  ["Customers list", `/admin/customers?page=1&pageSize=25`],
  ...["sales", "channels", "products", "categories", "payments", "customers", "staff", "wastage", "inventory", "tax", "purchases", "expenses", "profit-loss"].map((k) => [`Report ${k}, 1 year`, `/reports/${k}?${year}${k === "sales" ? "&groupBy=month" : ""}`]),
  ...["sales", "products", "categories", "tax", "staff"].map((k) => [`Report ${k}, 7 days`, `/reports/${k}?${week}`]),
  ["Report sales, 1 year, Excel", `/reports/sales?${year}&format=xlsx`],
  ["Report products, 1 year, PDF", `/reports/products?${year}&format=pdf`],
  ["Stock movements", `/inventory/movements?page=1&pageSize=50`],
  ["Audience: bought in 30 days", `/notifications/audience/ORDERED_LAST_30_DAYS`],
  ["Audience: lapsed 60 days", `/notifications/audience/NOT_ORDERED_60_DAYS`],
];
const rows = [];
for (const [label, p] of paths) {
  const ms = [];
  let status = 0;
  for (let i = 0; i < 3; i++) {
    const t0 = performance.now();
    const r = await fetch(`${API}${p}`, { headers: { Authorization: `Bearer ${token}` } });
    await r.arrayBuffer();
    status = r.status;
    ms.push(performance.now() - t0);
  }
  ms.sort((a, b) => a - b);
  rows.push({ endpoint: label, status, "median ms": Math.round(ms[1]) });
}
if (customer) {
  const t0 = performance.now();
  await (await fetch(`${API}/me/notifications`, { headers: { Authorization: `Bearer ${customer}` } })).arrayBuffer();
  rows.push({ endpoint: "Customer inbox", status: 200, "median ms": Math.round(performance.now() - t0) });
}
console.table(rows);
