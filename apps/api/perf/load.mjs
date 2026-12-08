// Load test for the two busiest write paths: online checkout and counter (POS) billing.
// No extra tools needed: plain fetch with N virtual users each looping for a fixed time.
//
// Run against a NON-production API started with RATE_LIMIT_ENABLED=false (all traffic comes
// from one machine) and LOG_LEVEL=info (sign-up codes are read from the console SMS log):
//   API=http://localhost:4301 EMAIL=owner@... PASSWORD=... API_LOG=/tmp/load-api.log node perf/load.mjs
// Options: SECONDS=30 CUSTOMERS=20 TILLS=6
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";

const BASE = `${process.env.API ?? "http://localhost:4301"}/api/v1`;
const SECONDS = Number(process.env.SECONDS ?? 30);
const CUSTOMERS = Number(process.env.CUSTOMERS ?? 20);
const TILLS = Number(process.env.TILLS ?? 6);
const LOG = process.env.API_LOG ?? "/tmp/load-api.log";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(method, path, { token, body, key } = {}) {
  const headers = { "Content-Type": "application/json", "X-Client-Platform": "ANDROID" };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (key) headers["Idempotency-Key"] = key;
  const r = await fetch(`${BASE}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: r.status, body: json };
}
function must(r, what) {
  if (r.status >= 300) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.body?.error ?? r.body)}`);
  return r.body?.data;
}

// ---------------------------------------------------------------- setup
const owner = must(await call("POST", "/auth/login", { body: { email: process.env.EMAIL, password: process.env.PASSWORD } }), "owner login").accessToken;
const branch = must(await call("GET", "/inventory/branches", { token: owner }), "branches")[0];
const roles = must(await call("GET", "/roles", { token: owner }), "roles");
const cashierRole = roles.find((r) => r.code === "CASHIER").id;
const products = must(await call("GET", "/products?pageSize=50", {}), "products");
const items = must(await call("GET", "/inventory/items?pageSize=100&type=FINISHED_PRODUCT", { token: owner }), "items");
const tracked = new Set(items.map((i) => i.productVariantId));
const untracked = products.map((p) => p.defaultVariantId).filter((v) => !tracked.has(v));
// Two stock-tracked items get plenty of stock so every bill also exercises the stock ledger lock.
const hot = items.slice(0, 2);
for (const i of hot) must(await call("POST", "/inventory/adjustments", { token: owner, body: { inventoryItemId: i.id, direction: "IN", quantity: "100000", reason: "Load test stock" } }), "stock in");
// Orders are booked into open time slots over the next week, as the shop may be closed right now.
const slotDays = must(await call("GET", "/store/slots", {}), "slots");
const openSlots = slotDays.flatMap((d) => d.slots.filter((x) => x.available).map((x) => ({ scheduledDate: d.date, slotId: x.id })));
if (!openSlots.length) throw new Error("No open pickup slots in the next 7 days");
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const basket = () => [
  { variantId: pick(untracked), quantity: 1 + Math.floor(Math.random() * 3) },
  { variantId: pick(untracked), quantity: 1 },
  { variantId: pick(hot).productVariantId, quantity: 1 },
];
// Merge duplicate variants: the POS rejects the same line twice.
const merge = (lines) => Object.values(lines.reduce((a, l) => ((a[l.variantId] = a[l.variantId] ? { ...l, quantity: a[l.variantId].quantity + l.quantity } : l), a), {}));

// Customers sign up the normal way (OTP), one at a time so each code is read from the log.
const customers = [];
for (let i = 0; i < CUSTOMERS; i++) {
  const phone = `+9198${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
  must(await call("POST", "/auth/otp/request", { body: { phone } }), "otp request");
  let code = null;
  for (let tries = 0; tries < 40 && !code; tries++) {
    await sleep(50);
    const lines = readFileSync(LOG, "utf8").split("\n").reverse();
    const hit = lines.find((l) => l.includes(`*****${phone.slice(-2)}`) && l.includes(phone.slice(0, 5)));
    code = hit?.match(/: (\d{4,8})/)?.[1] ?? null;
  }
  if (!code) throw new Error("No OTP found in the API log; start the API with LOG_LEVEL=info and API_LOG pointing at its log");
  customers.push(must(await call("POST", "/auth/otp/verify", { body: { phone, code, fullName: `Load customer ${i + 1}` } }), "otp verify").accessToken);
}

// Each till gets its own cashier and open shift, as in a real shop.
const tills = [];
const tag = Date.now().toString(36).toUpperCase();
for (let i = 0; i < TILLS; i++) {
  const t = must(await call("POST", `/admin/branches/${branch.id}/terminals`, { token: owner, body: { code: `L${tag}${i}`.slice(0, 16), name: `Load till ${i + 1}` } }), "till");
  const terminal = (Array.isArray(t) ? t : [t]).find((x) => x.code === `L${tag}${i}`.slice(0, 16)) ?? t;
  const email = `load.${tag.toLowerCase()}.${i}@perf.local`;
  must(await call("POST", "/staff", { token: owner, body: { fullName: `Load cashier ${i + 1}`, email, password: "LoadPass1", branchId: branch.id, designation: "Cashier", roles: [{ roleId: cashierRole, branchId: null }] } }), "cashier");
  const token = must(await call("POST", "/auth/login", { body: { email, password: "LoadPass1" } }), "cashier login").accessToken;
  const session = must(await call("POST", "/pos/sessions", { token, body: { terminalId: terminal.id, openingCash: "1000.00" } }), "shift");
  tills.push({ token, sessionId: session.id });
}
console.log(`Set up ${customers.length} customers and ${tills.length} tills. Running ${SECONDS}s…`);

// ---------------------------------------------------------------- run
const stats = {};
function record(name, ms, status) {
  const s = (stats[name] ??= { ms: [], codes: {} });
  s.ms.push(ms);
  s.codes[status] = (s.codes[status] ?? 0) + 1;
}
async function timed(name, fn) {
  const t0 = performance.now();
  const r = await fn();
  record(name, performance.now() - t0, r.status);
  return r;
}
const until = Date.now() + SECONDS * 1000;
const errors = new Map();
let blockerShown = false;
const noteError = (r) => { if (r.status >= 400) { const k = `${r.status} ${r.body?.error?.code ?? ""}`; errors.set(k, (errors.get(k) ?? 0) + 1); } };

async function shopper(token) {
  while (Date.now() < until) {
    noteError(await timed("Browse menu", () => call("GET", "/products?pageSize=24", { token })));
    for (const l of merge(basket())) noteError(await timed("Add to cart", () => call("POST", "/cart/items", { token, body: l })));
    const checkout = { fulfillmentType: "PICKUP", ...pick(openSlots) };
    const pq = await timed("Checkout quote", () => call("POST", "/checkout/quote", { token, body: checkout }));
    noteError(pq);
    if (pq.body?.data?.blockers?.length && !blockerShown) { blockerShown = true; console.log("Checkout blocked:", pq.body.data.blockers); }
    noteError(await timed("Place order", () => call("POST", "/orders", { token, key: randomUUID(), body: { checkout, paymentMethod: "COD" } })));
  }
}
async function cashier({ token, sessionId }) {
  while (Date.now() < until) {
    const lines = merge(basket());
    const q = await timed("POS quote", () => call("POST", "/pos/quote", { token, body: { items: lines } }));
    noteError(q);
    const total = q.body?.data?.totals?.total ?? q.body?.data?.total ?? "5000.00";
    noteError(await timed("POS bill", () => call("POST", "/pos/sales", { token, key: randomUUID(), body: { sessionId, items: lines, payments: [{ method: Math.random() < 0.5 ? "CASH" : "UPI", amount: total }] } })));
  }
}
const t0 = Date.now();
await Promise.all([...customers.map(shopper), ...tills.map(cashier)]);
const secs = (Date.now() - t0) / 1000;

// ---------------------------------------------------------------- report
const pct = (a, p) => a[Math.min(a.length - 1, Math.floor((p / 100) * a.length))];
const table = Object.entries(stats).map(([name, s]) => {
  const a = [...s.ms].sort((x, y) => x - y);
  const ok = Object.entries(s.codes).filter(([c]) => Number(c) < 400).reduce((n, [, v]) => n + v, 0);
  return { step: name, requests: a.length, "per sec": +(a.length / secs).toFixed(1), "ok %": +((100 * ok) / a.length).toFixed(1), "p50 ms": Math.round(pct(a, 50)), "p95 ms": Math.round(pct(a, 95)), "p99 ms": Math.round(pct(a, 99)), "max ms": Math.round(a[a.length - 1]) };
});
console.table(table);
if (errors.size) console.log("Errors:", Object.fromEntries(errors));
const orders = stats["Place order"]?.codes ?? {};
const bills = stats["POS bill"]?.codes ?? {};
console.log(`Orders placed: ${orders[201] ?? 0}  Bills completed: ${bills[201] ?? 0}  in ${secs.toFixed(0)}s with ${CUSTOMERS} shoppers and ${TILLS} tills`);
