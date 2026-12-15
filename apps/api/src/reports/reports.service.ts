import { Injectable } from "@nestjs/common";
import { Prisma } from "@erp/database";
import { PERMISSIONS, type PermissionCode } from "@erp/shared-types";
import type { AuthContext } from "../auth/auth-context";
import { PrismaService } from "../common/prisma.service";
import { addDays, istStartOfDay } from "../commerce/time";
import type { Cell, Report, ReportColumn, ReportSection } from "./report";

export type GroupBy = "day" | "week" | "month";
export interface ReportInput {
  from: string;
  to: string;
  groupBy: GroupBy;
}

interface Ctx extends ReportInput {
  start: Date;
  end: Date;
  branchId: string | null;
  /** `AND <alias>.branch_id = …` when the caller works in one branch, else nothing. */
  bf: (alias: string) => Prisma.Sql;
}

type Dec = Prisma.Decimal | number | string | null | undefined;
const ZERO = new Prisma.Decimal(0);
const dec = (v: Dec) => (v === null || v === undefined ? ZERO : new Prisma.Decimal(v));
const m = (v: Dec) => dec(v).toFixed(2);
const n = (v: unknown) => Number(v ?? 0);
const pct = (part: Dec, whole: Dec) => (dec(whole).isZero() ? null : Number(dec(part).dividedBy(dec(whole)).times(100).toFixed(1)));

const col = (key: string, label: string, type: ReportColumn["type"] = "text"): ReportColumn => ({ key, label, type });

const CHANNEL: Record<string, string> = { WEB: "Website", ANDROID: "Android app", IOS: "iPhone app", PHONE: "Phone order", WHATSAPP: "WhatsApp", POS: "Counter (POS)" };
const FULFIL: Record<string, string> = { DELIVERY: "Delivery", PICKUP: "Pickup", COUNTER: "Counter" };
const METHOD: Record<string, string> = { UPI: "UPI", CARD: "Card", NET_BANKING: "Net banking", WALLET: "Wallet", CASH: "Cash", OTHER: "Other" };
const WASTE: Record<string, string> = { BURNT: "Burnt", DAMAGED: "Damaged", EXPIRED: "Expired", QUALITY_REJECTED: "Failed quality check", SPILLAGE: "Spillage", OVER_PRODUCTION: "Over-production", OTHER: "Other" };
const KIND: Record<string, string> = { FINISHED_PRODUCT: "Ready item", RAW_MATERIAL: "Ingredient", PACKAGING: "Packaging" };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const REPORTS: Array<{ key: string; title: string; description: string; permission: PermissionCode }> = [
  { key: "sales", title: "Sales summary", description: "Sales, discounts, GST and refunds over time, online and counter together.", permission: PERMISSIONS.REPORTS_VIEW },
  { key: "channels", title: "Sales by channel", description: "Website, apps and counter; delivery, pickup and counter.", permission: PERMISSIONS.REPORTS_VIEW },
  { key: "products", title: "Product sales", description: "Quantity, sales, cost and margin for each product.", permission: PERMISSIONS.REPORTS_VIEW },
  { key: "categories", title: "Category sales", description: "Food against bakery, and each category.", permission: PERMISSIONS.REPORTS_VIEW },
  { key: "payments", title: "Payments", description: "Money in by payment method, less refunds.", permission: PERMISSIONS.REPORTS_VIEW },
  { key: "customers", title: "Customers", description: "New and repeat customers, and the top spenders.", permission: PERMISSIONS.REPORTS_VIEW },
  { key: "staff", title: "Staff performance", description: "Attendance, hours, counter bills, production and tasks per person.", permission: PERMISSIONS.REPORTS_VIEW },
  { key: "wastage", title: "Wastage", description: "What was thrown away, why, and what it cost.", permission: PERMISSIONS.REPORTS_VIEW },
  { key: "inventory", title: "Stock value", description: "Stock on hand and its value at average cost, as of now.", permission: PERMISSIONS.REPORTS_VIEW },
  { key: "tax", title: "GST summary", description: "Output GST by rate and HSN, credit notes, and input GST on purchases.", permission: PERMISSIONS.REPORTS_FINANCIAL },
  { key: "purchases", title: "Purchases", description: "Supplier bills, payments and what is still owed.", permission: PERMISSIONS.REPORTS_FINANCIAL },
  { key: "expenses", title: "Expenses", description: "Running costs by category and over time.", permission: PERMISSIONS.REPORTS_FINANCIAL },
  { key: "profit-loss", title: "Profit and loss", description: "Net sales, cost of goods, wastage and expenses down to net profit.", permission: PERMISSIONS.REPORTS_FINANCIAL },
];

/**
 * Business reports. Every number comes from posted records:
 * - Sales: online orders by the time they were placed (not cancelled) and counter bills by the time they were completed.
 * - Refunds: by the date the refund was made, against sales that still stand (cancelled sales are already left out).
 * - Cost of goods: stock-tracked items at the batch cost recorded when stock left; made-to-order items at the variant's cost price.
 * Dates are IST calendar days.
 */
@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  async build(key: string, auth: Pick<AuthContext, "branchId">, input: ReportInput): Promise<Report> {
    const def = REPORTS.find((r) => r.key === key)!;
    const ctx: Ctx = {
      ...input,
      start: istStartOfDay(input.from),
      end: istStartOfDay(addDays(input.to, 1)),
      branchId: auth.branchId,
      bf: (alias) => (auth.branchId ? Prisma.sql`AND ${Prisma.raw(alias)}.branch_id = ${auth.branchId}` : Prisma.empty),
    };
    const branch = auth.branchId ? ((await this.prisma.branch.findUnique({ where: { id: auth.branchId }, select: { name: true } }))?.name ?? null) : null;
    const body = await this.builders[key]!(ctx);
    return { key, title: def.title, from: input.from, to: input.to, groupBy: input.groupBy, generatedAt: new Date().toISOString(), branch: branch ?? "All branches", notes: [], ...body };
  }

  private readonly builders: Record<string, (c: Ctx) => Promise<Pick<Report, "summary" | "sections"> & { notes?: string[] }>> = {
    sales: (c) => this.sales(c),
    channels: (c) => this.channels(c),
    products: (c) => this.products(c),
    categories: (c) => this.categories(c),
    payments: (c) => this.payments(c),
    customers: (c) => this.customers(c),
    staff: (c) => this.staff(c),
    wastage: (c) => this.wastage(c),
    inventory: (c) => this.inventory(c),
    tax: (c) => this.tax(c),
    purchases: (c) => this.purchases(c),
    expenses: (c) => this.expenses(c),
    "profit-loss": (c) => this.profitLoss(c),
  };

  // ------------------------------------------------------------ building blocks

  /** One row per sale that stands: online orders (not cancelled) and completed counter bills. */
  private docs(c: Ctx) {
    return Prisma.sql`
      SELECT 'ONLINE' AS src, o.channel AS channel, o.fulfillment_type AS fulfil, o.id, o.customer_id, o.placed_at AS at,
             o.discount_total + o.loyalty_discount AS discount, o.taxable_amount, o.tax_total, o.round_off, o.grand_total,
             o.grand_total - o.taxable_amount - o.tax_total - o.round_off AS charges
      FROM orders o
      WHERE o.placed_at >= ${c.start} AND o.placed_at < ${c.end} AND o.status <> 'CANCELLED' ${c.bf("o")}
      UNION ALL
      SELECT 'POS', 'POS', 'COUNTER', s.id, s.customer_id, s.completed_at,
             s.discount_total, s.taxable_amount, s.tax_total, s.round_off, s.grand_total, CAST(0 AS DECIMAL(12,2))
      FROM pos_sales s
      WHERE s.completed_at >= ${c.start} AND s.completed_at < ${c.end} AND s.status IN ('COMPLETED', 'REFUNDED') ${c.bf("s")}`;
  }

  /** One row per item line of the sales in `docs`. */
  private lines(c: Ctx) {
    return Prisma.sql`
      SELECT 'ONLINE' AS src, o.placed_at AS at, li.product_variant_id, li.product_name, li.variant_name, li.catalog_type AS catalog_type,
             li.hsn_code, li.tax_rate, CAST(li.quantity AS DECIMAL(14,3)) AS qty, li.discount_amount, li.taxable_amount,
             li.cgst_amount, li.sgst_amount, li.igst_amount, li.line_total
      FROM order_items li JOIN orders o ON o.id = li.order_id
      WHERE o.placed_at >= ${c.start} AND o.placed_at < ${c.end} AND o.status <> 'CANCELLED' ${c.bf("o")}
      UNION ALL
      SELECT 'POS', s.completed_at, li.product_variant_id, li.product_name, li.variant_name, li.catalog_type,
             li.hsn_code, li.tax_rate, li.quantity, li.discount_amount, li.taxable_amount,
             li.cgst_amount, li.sgst_amount, li.igst_amount, li.line_total
      FROM pos_sale_items li JOIN pos_sales s ON s.id = li.pos_sale_id
      WHERE s.completed_at >= ${c.start} AND s.completed_at < ${c.end} AND s.status IN ('COMPLETED', 'REFUNDED') ${c.bf("s")}`;
  }

  /** Money given back in the period on sales that still stand. `ex_tax` takes GST out (credit note split, or pro rata online). */
  private refunds(c: Ctx) {
    return Prisma.sql`
      SELECT r.created_at AS at, r.amount, COALESCE(r.method, 'OTHER') AS method, 'ONLINE' AS src,
             CASE WHEN o.grand_total > 0 THEN r.amount * (o.grand_total - o.tax_total) / o.grand_total ELSE r.amount END AS ex_tax
      FROM refunds r JOIN orders o ON o.id = r.order_id
      WHERE r.status IN ('APPROVED', 'PROCESSING', 'COMPLETED') AND o.status <> 'CANCELLED'
        AND r.created_at >= ${c.start} AND r.created_at < ${c.end} ${c.bf("o")}
      UNION ALL
      SELECT r.created_at, r.amount, COALESCE(r.method, 'OTHER'), 'POS', COALESCE(i.taxable_amount, r.amount)
      FROM refunds r JOIN pos_sales s ON s.id = r.pos_sale_id
      LEFT JOIN invoices i ON i.type = 'CREDIT_NOTE' AND i.branch_id = s.branch_id AND i.invoice_number = r.credit_note_number
      WHERE r.status = 'COMPLETED' AND s.status <> 'CANCELLED'
        AND r.created_at >= ${c.start} AND r.created_at < ${c.end} ${c.bf("s")}`;
  }

  /** Period key (YYYY-MM-DD of the day, Monday of the week, or 1st of the month) of a UTC timestamp, in IST. */
  private bucket(c: Ctx, expr: Prisma.Sql) {
    return this.dateBucket(c, Prisma.sql`CAST(DATEADD(minute, 330, ${expr}) AS date)`);
  }

  /** Same as bucket() for a value that already is a calendar date. */
  private dateBucket(c: Ctx, d: Prisma.Sql) {
    if (c.groupBy === "month") return Prisma.sql`CONVERT(char(10), DATEFROMPARTS(YEAR(${d}), MONTH(${d}), 1), 23)`;
    if (c.groupBy === "week") return Prisma.sql`CONVERT(char(10), DATEADD(day, -((DATEPART(weekday, ${d}) + @@DATEFIRST - 2) % 7), ${d}), 23)`;
    return Prisma.sql`CONVERT(char(10), ${d}, 23)`;
  }

  /** Every period in the range, so quiet days show as zero instead of disappearing. */
  private periods(c: Ctx): Array<{ key: string; label: string }> {
    const out: Array<{ key: string; label: string }> = [];
    const first = (d: string) => {
      if (c.groupBy === "month") return `${d.slice(0, 7)}-01`;
      if (c.groupBy === "week") {
        const dow = new Date(`${d}T00:00:00Z`).getUTCDay();
        return addDays(d, -((dow + 6) % 7));
      }
      return d;
    };
    for (let d = first(c.from); d <= c.to; ) {
      const label = c.groupBy === "month" ? `${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}` : c.groupBy === "week" ? `Week of ${d}` : d;
      out.push({ key: d, label });
      if (c.groupBy === "month") {
        const [y, mo] = [Number(d.slice(0, 4)), Number(d.slice(5, 7))];
        d = mo === 12 ? `${y + 1}-01-01` : `${y}-${String(mo + 1).padStart(2, "0")}-01`;
      } else d = addDays(d, c.groupBy === "week" ? 7 : 1);
    }
    return out;
  }

  /** Cost of goods per variant: stock-tracked at recorded batch cost, made-to-order at cost price. */
  private async cogsByVariant(c: Ctx) {
    const [tracked, untracked] = await Promise.all([
      this.prisma.$queryRaw<Array<{ variant_id: string; cost: Prisma.Decimal }>>`
        SELECT ii.product_variant_id AS variant_id,
               SUM(CASE WHEN m.type IN ('SALE_ONLINE', 'SALE_POS') THEN 1 ELSE -1 END * ABS(m.quantity) * COALESCE(m.unit_cost, ii.average_cost, 0)) AS cost
        FROM stock_movements m JOIN inventory_items ii ON ii.id = m.inventory_item_id
        WHERE m.type IN ('SALE_ONLINE', 'SALE_POS', 'SALE_RETURN', 'ORDER_CANCEL_REVERSAL') AND ii.product_variant_id IS NOT NULL
          AND m.created_at >= ${c.start} AND m.created_at < ${c.end} ${c.bf("m")}
        GROUP BY ii.product_variant_id`,
      this.prisma.$queryRaw<Array<{ variant_id: string; cost: Prisma.Decimal | null; missing: bigint }>>`
        WITH l AS (${this.lines(c)})
        SELECT l.product_variant_id AS variant_id, SUM(l.qty * pv.cost_price) AS cost, SUM(CASE WHEN pv.cost_price IS NULL THEN 1 ELSE 0 END) AS missing
        FROM l JOIN product_variants pv ON pv.id = l.product_variant_id
        WHERE pv.track_stock = 0
        GROUP BY l.product_variant_id`,
    ]);
    const cost = new Map<string, Prisma.Decimal>();
    for (const r of [...tracked, ...untracked]) cost.set(r.variant_id, (cost.get(r.variant_id) ?? ZERO).plus(dec(r.cost)));
    const missing = untracked.reduce((s, r) => s + n(r.missing), 0);
    // Variants with no cost at all: their margin is unknown, not 100%.
    const unknown = new Set(untracked.filter((r) => n(r.missing) > 0 && dec(r.cost).isZero()).map((r) => r.variant_id));
    return { cost, total: [...cost.values()].reduce((s, v) => s.plus(v), ZERO), missing, unknown };
  }

  private costNote(missing: number) {
    return missing ? [`${missing} made-to-order line${missing === 1 ? " has" : "s have"} no cost price set, so ${missing === 1 ? "its" : "their"} cost is counted as zero. Set cost prices on those variants for a true margin.`] : [];
  }

  // ------------------------------------------------------------------- reports

  private async sales(c: Ctx) {
    const [rows, refunds, totals] = await Promise.all([
      this.prisma.$queryRaw<Array<{ p: string; bills: bigint; gross: Prisma.Decimal; discount: Prisma.Decimal; tax: Prisma.Decimal }>>`
        WITH d AS (${this.docs(c)})
        SELECT x.p, COUNT(*) AS bills, SUM(x.grand_total) AS gross, SUM(x.discount) AS discount, SUM(x.tax_total) AS tax
        FROM (SELECT ${this.bucket(c, Prisma.sql`d.at`)} AS p, d.grand_total, d.discount, d.tax_total FROM d) x GROUP BY x.p`,
      this.prisma.$queryRaw<Array<{ p: string; amount: Prisma.Decimal }>>`
        WITH r AS (${this.refunds(c)}) SELECT x.p, SUM(x.amount) AS amount FROM (SELECT ${this.bucket(c, Prisma.sql`r.at`)} AS p, r.amount FROM r) x GROUP BY x.p`,
      this.prisma.$queryRaw<Array<{ online: bigint; counter: bigint }>>`
        WITH d AS (${this.docs(c)}) SELECT SUM(CASE WHEN src = 'ONLINE' THEN 1 ELSE 0 END) AS online, SUM(CASE WHEN src = 'POS' THEN 1 ELSE 0 END) AS counter FROM d`,
    ]);
    const by = new Map(rows.map((r) => [r.p, r]));
    const ref = new Map(refunds.map((r) => [r.p, dec(r.amount)]));
    let [bills, gross, disc, tax, back] = [0, ZERO, ZERO, ZERO, ZERO];
    const out = this.periods(c).map(({ key, label }) => {
      const r = by.get(key);
      const rf = ref.get(key) ?? ZERO;
      bills += n(r?.bills);
      gross = gross.plus(dec(r?.gross));
      disc = disc.plus(dec(r?.discount));
      tax = tax.plus(dec(r?.tax));
      back = back.plus(rf);
      return { key, period: label, bills: n(r?.bills), gross: m(r?.gross), discount: m(r?.discount), tax: m(r?.tax), refunds: m(rf), net: m(dec(r?.gross).minus(rf)) };
    });
    return {
      summary: [
        { label: "Gross sales", value: m(gross), type: "money" as const, hint: "Bill totals including GST" },
        { label: "Refunds", value: m(back), type: "money" as const },
        { label: "Net sales", value: m(gross.minus(back)), type: "money" as const },
        { label: "Orders and bills", value: bills, type: "number" as const, hint: `${n(totals[0]?.online)} online, ${n(totals[0]?.counter)} at the counter` },
        { label: "Average bill", value: bills ? m(gross.dividedBy(bills)) : null, type: "money" as const },
        { label: "Discounts given", value: m(disc), type: "money" as const },
        { label: "GST collected", value: m(tax), type: "money" as const },
      ],
      sections: [
        {
          title: "By period",
          columns: [col("period", "Period", c.groupBy === "day" ? "date" : "text"), col("bills", "Orders and bills", "number"), col("gross", "Gross sales", "money"), col("discount", "Discounts", "money"), col("tax", "GST", "money"), col("refunds", "Refunds", "money"), col("net", "Net sales", "money")],
          rows: out,
          totals: { period: "Total", bills, gross: m(gross), discount: m(disc), tax: m(tax), refunds: m(back), net: m(gross.minus(back)) },
        },
      ],
    };
  }

  private async channels(c: Ctx) {
    const [byChannel, byFulfil] = await Promise.all([
      this.prisma.$queryRaw<Array<{ k: string; bills: bigint; gross: Prisma.Decimal }>>`
        WITH d AS (${this.docs(c)}) SELECT d.channel AS k, COUNT(*) AS bills, SUM(d.grand_total) AS gross FROM d GROUP BY d.channel ORDER BY 3 DESC`,
      this.prisma.$queryRaw<Array<{ k: string; bills: bigint; gross: Prisma.Decimal }>>`
        WITH d AS (${this.docs(c)}) SELECT d.fulfil AS k, COUNT(*) AS bills, SUM(d.grand_total) AS gross FROM d GROUP BY d.fulfil ORDER BY 3 DESC`,
    ]);
    const total = byChannel.reduce((s, r) => s.plus(r.gross), ZERO);
    const bills = byChannel.reduce((s, r) => s + n(r.bills), 0);
    const section = (title: string, rows: typeof byChannel, names: Record<string, string>): ReportSection => ({
      title,
      columns: [col("name", title.replace("By ", "").replace(/^./, (x) => x.toUpperCase())), col("bills", "Orders and bills", "number"), col("gross", "Sales", "money"), col("share", "Share of sales", "percent"), col("avg", "Average bill", "money")],
      rows: rows.map((r) => ({ key: r.k, name: names[r.k] ?? r.k, bills: n(r.bills), gross: m(r.gross), share: pct(r.gross, total), avg: m(dec(r.gross).dividedBy(Math.max(1, n(r.bills)))) })),
      totals: { name: "Total", bills, gross: m(total), share: total.isZero() ? null : 100, avg: bills ? m(total.dividedBy(bills)) : null },
    });
    const online = byChannel.filter((r) => r.k !== "POS").reduce((s, r) => s.plus(r.gross), ZERO);
    return {
      summary: [
        { label: "Sales", value: m(total), type: "money" as const },
        { label: "Online share", value: pct(online, total), type: "percent" as const },
        { label: "Counter share", value: pct(total.minus(online), total), type: "percent" as const },
      ],
      sections: [section("By channel", byChannel, CHANNEL), section("By fulfilment", byFulfil, FULFIL)],
    };
  }

  private async products(c: Ctx) {
    const [rows, cogs] = await Promise.all([
      this.prisma.$queryRaw<Array<{ variant_id: string; product: string; variant: string; type: string; qty: Prisma.Decimal; net: Prisma.Decimal; tax: Prisma.Decimal; gross: Prisma.Decimal }>>`
        WITH l AS (${this.lines(c)})
        SELECT l.product_variant_id AS variant_id, MAX(l.product_name) AS product, MAX(l.variant_name) AS variant, MAX(l.catalog_type) AS type,
               SUM(l.qty) AS qty, SUM(l.taxable_amount) AS net, SUM(l.cgst_amount + l.sgst_amount + l.igst_amount) AS tax, SUM(l.line_total) AS gross
        FROM l GROUP BY l.product_variant_id ORDER BY 6 DESC`,
      this.cogsByVariant(c),
    ]);
    let [qty, net, cost, costedNet] = [ZERO, ZERO, ZERO, ZERO];
    const out = rows.map((r) => {
      const k = cogs.cost.get(r.variant_id) ?? ZERO;
      const known = !cogs.unknown.has(r.variant_id);
      qty = qty.plus(r.qty);
      net = net.plus(r.net);
      cost = cost.plus(k);
      if (known) costedNet = costedNet.plus(r.net);
      return { key: r.variant_id, product: r.product, variant: r.variant, type: r.type === "FOOD" ? "Food" : "Bakery", qty: n(r.qty), net: m(r.net), tax: m(r.tax), gross: m(r.gross), cost: known ? m(k) : null, margin: known ? pct(dec(r.net).minus(k), r.net) : null };
    });
    return {
      summary: [
        { label: "Products sold", value: rows.length, type: "number" as const },
        { label: "Units sold", value: n(qty), type: "number" as const },
        { label: "Sales before GST", value: m(net), type: "money" as const },
        { label: "Gross margin", value: pct(costedNet.minus(cost), costedNet), type: "percent" as const, hint: cogs.unknown.size ? "On products with a known cost" : undefined },
      ],
      sections: [
        {
          title: "Products",
          columns: [col("product", "Product"), col("variant", "Variant"), col("type", "Type"), col("qty", "Qty", "number"), col("net", "Sales before GST", "money"), col("tax", "GST", "money"), col("gross", "Sales with GST", "money"), col("cost", "Cost", "money"), col("margin", "Margin", "percent")],
          rows: out,
          totals: { product: "Total", variant: "", type: "", qty: n(qty), net: m(net), tax: m(out.reduce((s, r) => s.plus(r.tax), ZERO)), gross: m(out.reduce((s, r) => s.plus(r.gross), ZERO)), cost: m(cost), margin: pct(costedNet.minus(cost), costedNet) },
        },
      ],
      notes: ["Sales before GST are after discounts. Delivery and packaging charges are not part of any product.", ...this.costNote(cogs.missing)],
    };
  }

  private async categories(c: Ctx) {
    const rows = await this.prisma.$queryRaw<Array<{ id: string; name: string; type: string; qty: Prisma.Decimal; net: Prisma.Decimal; gross: Prisma.Decimal; products: bigint }>>`
      WITH l AS (${this.lines(c)})
      SELECT cat.id, cat.name, l.catalog_type AS type, SUM(l.qty) AS qty, SUM(l.taxable_amount) AS net, SUM(l.line_total) AS gross, COUNT(DISTINCT p.id) AS products
      FROM l JOIN product_variants pv ON pv.id = l.product_variant_id JOIN products p ON p.id = pv.product_id JOIN categories cat ON cat.id = p.category_id
      GROUP BY cat.id, cat.name, l.catalog_type ORDER BY 5 DESC`;
    const total = rows.reduce((s, r) => s.plus(r.net), ZERO);
    const types = ["FOOD", "BAKERY"].map((t) => {
      const rs = rows.filter((r) => r.type === t);
      const net = rs.reduce((s, r) => s.plus(r.net), ZERO);
      return { key: t, name: t === "FOOD" ? "Food" : "Bakery", qty: n(rs.reduce((s, r) => s.plus(r.qty), ZERO)), net: m(net), gross: m(rs.reduce((s, r) => s.plus(r.gross), ZERO)), share: pct(net, total) };
    });
    return {
      summary: [
        { label: "Sales before GST", value: m(total), type: "money" as const },
        { label: "Food share", value: types[0]!.share, type: "percent" as const },
        { label: "Bakery share", value: types[1]!.share, type: "percent" as const },
      ],
      sections: [
        {
          title: "Food and bakery",
          columns: [col("name", "Menu"), col("qty", "Qty", "number"), col("net", "Sales before GST", "money"), col("gross", "Sales with GST", "money"), col("share", "Share", "percent")],
          rows: types,
        },
        {
          title: "By category",
          columns: [col("name", "Category"), col("type", "Menu"), col("products", "Products sold", "number"), col("qty", "Qty", "number"), col("net", "Sales before GST", "money"), col("gross", "Sales with GST", "money"), col("share", "Share", "percent")],
          rows: rows.map((r) => ({ key: r.id, name: r.name, type: r.type === "FOOD" ? "Food" : "Bakery", products: n(r.products), qty: n(r.qty), net: m(r.net), gross: m(r.gross), share: pct(r.net, total) })),
        },
      ],
    };
  }

  private async payments(c: Ctx) {
    const [online, counter, refunds] = await Promise.all([
      this.prisma.$queryRaw<Array<{ k: string; count: bigint; amount: Prisma.Decimal }>>`
        SELECT COALESCE(p.method, 'OTHER') AS k, COUNT(*) AS count, SUM(p.amount) AS amount
        FROM payments p JOIN orders o ON o.id = p.order_id
        WHERE p.status IN ('CAPTURED', 'REFUNDED') AND COALESCE(p.paid_at, p.updated_at) >= ${c.start} AND COALESCE(p.paid_at, p.updated_at) < ${c.end} ${c.bf("o")}
        GROUP BY COALESCE(p.method, 'OTHER')`,
      this.prisma.$queryRaw<Array<{ k: string; count: bigint; amount: Prisma.Decimal }>>`
        SELECT pp.method AS k, COUNT(*) AS count, SUM(pp.amount) AS amount
        FROM pos_payments pp JOIN pos_sales s ON s.id = pp.pos_sale_id
        WHERE s.status IN ('COMPLETED', 'REFUNDED', 'CANCELLED') AND s.completed_at >= ${c.start} AND s.completed_at < ${c.end} ${c.bf("s")}
        GROUP BY pp.method`,
      this.prisma.$queryRaw<Array<{ k: string; amount: Prisma.Decimal }>>`
        SELECT COALESCE(r.method, 'OTHER') AS k, SUM(r.amount) AS amount
        FROM refunds r LEFT JOIN orders o ON o.id = r.order_id LEFT JOIN pos_sales s ON s.id = r.pos_sale_id
        WHERE r.status IN ('APPROVED', 'PROCESSING', 'COMPLETED') AND r.created_at >= ${c.start} AND r.created_at < ${c.end}
          ${c.branchId ? Prisma.sql`AND COALESCE(o.branch_id, s.branch_id) = ${c.branchId}` : Prisma.empty}
        GROUP BY COALESCE(r.method, 'OTHER')`,
    ]);
    const keys = Object.keys(METHOD).filter((k) => [online, counter, refunds].some((l) => l.some((r) => r.k === k)));
    const get = (l: Array<{ k: string; amount: Prisma.Decimal }>, k: string) => dec(l.find((r) => r.k === k)?.amount);
    const rows = keys.map((k) => {
      const [on, co, rf] = [get(online, k), get(counter, k), get(refunds, k)];
      return { key: k, method: METHOD[k]!, online: m(on), counter: m(co), refunds: m(rf), net: m(on.plus(co).minus(rf)) };
    });
    const sum = (l: Array<{ amount: Prisma.Decimal }>) => l.reduce((s, r) => s.plus(r.amount), ZERO);
    const [on, co, rf] = [sum(online), sum(counter), sum(refunds)];
    const cash = get(counter, "CASH").plus(get(online, "CASH")).minus(get(refunds, "CASH"));
    return {
      summary: [
        { label: "Money in", value: m(on.plus(co)), type: "money" as const },
        { label: "Refunded", value: m(rf), type: "money" as const },
        { label: "Net received", value: m(on.plus(co).minus(rf)), type: "money" as const },
        { label: "Cash, net", value: m(cash), type: "money" as const, hint: "Should match the till counts for the period" },
      ],
      sections: [
        {
          title: "By payment method",
          columns: [col("method", "Method"), col("online", "Online orders", "money"), col("counter", "Counter", "money"), col("refunds", "Refunds", "money"), col("net", "Net", "money")],
          rows,
          totals: { method: "Total", online: m(on), counter: m(co), refunds: m(rf), net: m(on.plus(co).minus(rf)) },
        },
      ],
      notes: ["Online payments count when they were captured. Counter payments count when the bill was completed; bills cancelled later show their payment here and the refund in the refund column."],
    };
  }

  private async customers(c: Ctx) {
    const [stats, top, fresh] = await Promise.all([
      this.prisma.$queryRaw<Array<{ active: bigint; repeat: bigint; walkin: bigint; known: Prisma.Decimal | null }>>`
        WITH d AS (${this.docs(c)}), per AS (SELECT customer_id, COUNT(*) AS n FROM d WHERE customer_id IS NOT NULL GROUP BY customer_id)
        SELECT (SELECT COUNT(*) FROM per) AS active, (SELECT COUNT(*) FROM per WHERE n > 1) AS [repeat],
               (SELECT COUNT(*) FROM d WHERE customer_id IS NULL) AS walkin, (SELECT SUM(grand_total) FROM d WHERE customer_id IS NOT NULL) AS known`,
      this.prisma.$queryRaw<Array<{ id: string; name: string | null; phone: string | null; bills: bigint; spend: Prisma.Decimal; last: Date; first_order: Date | null }>>`
        WITH d AS (${this.docs(c)})
        SELECT TOP (25) u.id, u.full_name AS name, u.phone, COUNT(*) AS bills, SUM(d.grand_total) AS spend, MAX(d.at) AS last,
               (SELECT MIN(o.placed_at) FROM orders o WHERE o.customer_id = u.id AND o.placed_at IS NOT NULL) AS first_order
        FROM d JOIN users u ON u.id = d.customer_id
        GROUP BY u.id, u.full_name, u.phone ORDER BY 5 DESC`,
      this.prisma.user.count({ where: { type: "CUSTOMER", deletedAt: null, createdAt: { gte: c.start, lt: c.end } } }),
    ]);
    const s = stats[0]!;
    const mask = (p: string | null) => (p ? `•••• ${p.slice(-4)}` : "");
    const ist = (d: Date) => new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10);
    return {
      summary: [
        { label: "New sign-ups", value: fresh, type: "number" as const },
        { label: "Customers who bought", value: n(s.active), type: "number" as const },
        { label: "Repeat customers", value: n(s.repeat), type: "number" as const, hint: "Bought more than once in the period" },
        { label: "Repeat rate", value: pct(n(s.repeat), n(s.active)), type: "percent" as const },
        { label: "Walk-in bills", value: n(s.walkin), type: "number" as const, hint: "Counter bills with no customer attached" },
      ],
      sections: [
        {
          title: "Top customers",
          columns: [col("name", "Customer"), col("phone", "Phone"), col("bills", "Orders and bills", "number"), col("spend", "Spend", "money"), col("avg", "Average bill", "money"), col("last", "Last bought", "date")],
          rows: top.map((r) => ({ key: r.id, name: r.name ?? "Unnamed customer", phone: mask(r.phone), bills: n(r.bills), spend: m(r.spend), avg: m(dec(r.spend).dividedBy(Math.max(1, n(r.bills)))), last: ist(r.last) })),
        },
      ],
    };
  }

  private async staff(c: Ctx) {
    const rows = await this.prisma.$queryRaw<Array<{ id: string; code: string; name: string | null; designation: string; present: bigint; half: bigint; absent: bigint; minutes: bigint | null; bills: bigint; billed: Prisma.Decimal | null; batches: bigint; tasks: bigint }>>`
      SELECT sp.id, sp.employee_code AS code, u.full_name AS name, sp.designation,
        (SELECT COUNT(*) FROM staff_attendance a WHERE a.staff_id = sp.id AND a.status = 'PRESENT' AND a.date BETWEEN CAST(${c.from} AS date) AND CAST(${c.to} AS date)) AS present,
        (SELECT COUNT(*) FROM staff_attendance a WHERE a.staff_id = sp.id AND a.status = 'HALF_DAY' AND a.date BETWEEN CAST(${c.from} AS date) AND CAST(${c.to} AS date)) AS half,
        (SELECT COUNT(*) FROM staff_attendance a WHERE a.staff_id = sp.id AND a.status = 'ABSENT' AND a.date BETWEEN CAST(${c.from} AS date) AND CAST(${c.to} AS date)) AS absent,
        (SELECT SUM(a.worked_minutes) FROM staff_attendance a WHERE a.staff_id = sp.id AND a.date BETWEEN CAST(${c.from} AS date) AND CAST(${c.to} AS date)) AS minutes,
        (SELECT COUNT(*) FROM pos_sales s WHERE s.cashier_id = sp.id AND s.status IN ('COMPLETED', 'REFUNDED') AND s.completed_at >= ${c.start} AND s.completed_at < ${c.end}) AS bills,
        (SELECT SUM(s.grand_total) FROM pos_sales s WHERE s.cashier_id = sp.id AND s.status IN ('COMPLETED', 'REFUNDED') AND s.completed_at >= ${c.start} AND s.completed_at < ${c.end}) AS billed,
        (SELECT COUNT(*) FROM production_orders po WHERE po.assigned_to_id = sp.id AND po.completed_at >= ${c.start} AND po.completed_at < ${c.end}) AS batches,
        (SELECT COUNT(*) FROM staff_tasks t WHERE t.assignee_id = sp.id AND t.status = 'DONE' AND t.completed_at >= ${c.start} AND t.completed_at < ${c.end}) AS tasks
      FROM staff_profiles sp JOIN users u ON u.id = sp.user_id
      WHERE sp.deleted_at IS NULL ${c.bf("sp")}
      ORDER BY u.full_name`;
    const hours = (v: bigint | null) => Number((n(v) / 60).toFixed(1));
    const out = rows
      .filter((r) => n(r.present) + n(r.half) + n(r.absent) + n(r.bills) + n(r.batches) + n(r.tasks) > 0)
      .map((r) => ({ key: r.id, name: r.name ?? r.code, code: r.code, designation: r.designation, present: n(r.present), half: n(r.half), absent: n(r.absent), hours: hours(r.minutes), bills: n(r.bills), billed: m(r.billed), batches: n(r.batches), tasks: n(r.tasks) }));
    return {
      summary: [
        { label: "Staff with activity", value: out.length, type: "number" as const },
        { label: "Hours worked", value: Number(out.reduce((s, r) => s + r.hours, 0).toFixed(1)), type: "number" as const },
        { label: "Days absent", value: out.reduce((s, r) => s + r.absent, 0), type: "number" as const },
        { label: "Tasks done", value: out.reduce((s, r) => s + r.tasks, 0), type: "number" as const },
      ],
      sections: [
        {
          title: "By person",
          columns: [col("name", "Name"), col("code", "Code"), col("designation", "Role"), col("present", "Days present", "number"), col("half", "Half days", "number"), col("absent", "Absent", "number"), col("hours", "Hours", "number"), col("bills", "Counter bills", "number"), col("billed", "Billed", "money"), col("batches", "Batches made", "number"), col("tasks", "Tasks done", "number")],
          rows: out,
        },
      ],
      notes: ["Absent days are those marked by a manager or closed out by the roster; days without a shift are not counted."],
    };
  }

  private async wastage(c: Ctx) {
    const rows = await this.prisma.$queryRaw<Array<{ id: string; item: string; kind: string; unit: string; reason: string; qty: Prisma.Decimal; cost: Prisma.Decimal | null }>>`
      SELECT ii.id, ii.name AS item, ii.kind AS kind, ii.unit AS unit, w.reason AS reason, SUM(w.quantity) AS qty,
             SUM(COALESCE(w.cost_amount, CASE WHEN mv.n > 0 THEN mv.known + mv.uncosted_qty * COALESCE(ii.average_cost, 0) END, w.quantity * ii.average_cost)) AS cost
      FROM production_wastage w JOIN inventory_items ii ON ii.id = w.inventory_item_id
      OUTER APPLY (
        -- SQL Server cannot mix an outer column (ii.average_cost) into an aggregate here, so the
        -- movements without a unit cost are summed as quantity and priced outside.
        SELECT COUNT(*) AS n, SUM(ABS(m.quantity) * COALESCE(m.unit_cost, 0)) AS known,
               SUM(CASE WHEN m.unit_cost IS NULL THEN ABS(m.quantity) ELSE 0 END) AS uncosted_qty, MAX(m.branch_id) AS branch_id
        FROM stock_movements m WHERE m.reference_type = 'WASTAGE' AND m.reference_id = w.id
      ) mv
      LEFT JOIN production_order_items poi ON poi.id = w.production_order_item_id
      LEFT JOIN production_orders po ON po.id = poi.production_order_id
      WHERE w.created_at >= ${c.start} AND w.created_at < ${c.end}
        ${c.branchId ? Prisma.sql`AND COALESCE(mv.branch_id, po.branch_id) = ${c.branchId}` : Prisma.empty}
      GROUP BY ii.id, ii.name, ii.kind, ii.unit, w.reason ORDER BY 7 DESC`;
    const total = rows.reduce((s, r) => s.plus(dec(r.cost)), ZERO);
    const reasons = new Map<string, Prisma.Decimal>();
    for (const r of rows) reasons.set(r.reason, (reasons.get(r.reason) ?? ZERO).plus(dec(r.cost)));
    const top = [...reasons.entries()].sort((a, b) => b[1].comparedTo(a[1]))[0];
    return {
      summary: [
        { label: "Wastage cost", value: m(total), type: "money" as const },
        { label: "Items wasted", value: new Set(rows.map((r) => r.id)).size, type: "number" as const },
        { label: "Biggest reason", value: top ? WASTE[top[0]] ?? top[0] : null, type: "text" as const },
      ],
      sections: [
        {
          title: "By reason",
          columns: [col("reason", "Reason"), col("cost", "Cost", "money"), col("share", "Share", "percent")],
          rows: [...reasons.entries()].sort((a, b) => b[1].comparedTo(a[1])).map(([k, v]) => ({ key: k, reason: WASTE[k] ?? k, cost: m(v), share: pct(v, total) })),
          totals: { reason: "Total", cost: m(total), share: total.isZero() ? null : 100 },
        },
        {
          title: "By item",
          columns: [col("item", "Item"), col("kind", "Kind"), col("reason", "Reason"), col("qty", "Quantity", "number"), col("unit", "Unit"), col("cost", "Cost", "money")],
          rows: rows.map((r) => ({ key: `${r.id}:${r.reason}`, item: r.item, kind: KIND[r.kind] ?? r.kind, reason: WASTE[r.reason] ?? r.reason, qty: n(r.qty), unit: r.unit.toLowerCase(), cost: r.cost === null ? null : m(r.cost) })),
        },
      ],
    };
  }

  private async inventory(c: Ctx) {
    const rows = await this.prisma.$queryRaw<Array<{ id: string; name: string; sku: string; kind: string; unit: string; qty: Prisma.Decimal; cost: Prisma.Decimal | null; reorder: Prisma.Decimal }>>`
      SELECT ii.id, ii.name, ii.sku, ii.kind AS kind, ii.unit AS unit, SUM(sl.quantity_on_hand) AS qty, ii.average_cost AS cost, ii.reorder_level AS reorder
      FROM inventory_items ii JOIN stock_levels sl ON sl.inventory_item_id = ii.id
      WHERE ii.deleted_at IS NULL ${c.bf("sl")}
      GROUP BY ii.id, ii.name, ii.sku, ii.kind, ii.unit, ii.average_cost, ii.reorder_level
      HAVING SUM(sl.quantity_on_hand) <> 0
      ORDER BY SUM(sl.quantity_on_hand) * COALESCE(ii.average_cost, 0) DESC`;
    let [value, raw, ready, low, noCost] = [ZERO, ZERO, ZERO, 0, 0];
    const out = rows.map((r) => {
      const v = dec(r.qty).times(dec(r.cost));
      value = value.plus(v);
      if (r.kind === "FINISHED_PRODUCT") ready = ready.plus(v);
      else raw = raw.plus(v);
      if (dec(r.qty).lte(r.reorder) && dec(r.reorder).gt(0)) low++;
      if (r.cost === null) noCost++;
      return { key: r.id, name: r.name, sku: r.sku, kind: KIND[r.kind] ?? r.kind, qty: n(r.qty), unit: r.unit.toLowerCase(), cost: r.cost === null ? null : dec(r.cost).toFixed(2), value: m(v) };
    });
    return {
      summary: [
        { label: "Stock value", value: m(value), type: "money" as const },
        { label: "Ingredients and packaging", value: m(raw), type: "money" as const },
        { label: "Ready items", value: m(ready), type: "money" as const },
        { label: "At or below reorder level", value: low, type: "number" as const },
      ],
      sections: [
        {
          title: "Items in stock",
          columns: [col("name", "Item"), col("sku", "SKU"), col("kind", "Kind"), col("qty", "On hand", "number"), col("unit", "Unit"), col("cost", "Average cost", "money"), col("value", "Value", "money")],
          rows: out,
          totals: { name: "Total", sku: "", kind: "", qty: null, unit: "", cost: null, value: m(value) },
        },
      ],
      notes: [`Stock value is as of now, at weighted average cost; the date range does not apply.${noCost ? ` ${noCost} item${noCost === 1 ? " has" : "s have"} no cost yet and count as zero.` : ""}`],
    };
  }

  private async tax(c: Ctx) {
    const [rates, hsn, notes, input] = await Promise.all([
      this.prisma.$queryRaw<Array<{ rate: Prisma.Decimal; taxable: Prisma.Decimal; cgst: Prisma.Decimal; sgst: Prisma.Decimal; igst: Prisma.Decimal }>>`
        WITH l AS (${this.lines(c)})
        SELECT l.tax_rate AS rate, SUM(l.taxable_amount) AS taxable, SUM(l.cgst_amount) AS cgst, SUM(l.sgst_amount) AS sgst, SUM(l.igst_amount) AS igst
        FROM l GROUP BY l.tax_rate ORDER BY 1`,
      this.prisma.$queryRaw<Array<{ hsn: string | null; rate: Prisma.Decimal; qty: Prisma.Decimal; taxable: Prisma.Decimal; tax: Prisma.Decimal }>>`
        WITH l AS (${this.lines(c)})
        SELECT l.hsn_code AS hsn, l.tax_rate AS rate, SUM(l.qty) AS qty, SUM(l.taxable_amount) AS taxable, SUM(l.cgst_amount + l.sgst_amount + l.igst_amount) AS tax
        FROM l GROUP BY l.hsn_code, l.tax_rate ORDER BY CASE WHEN l.hsn_code IS NULL THEN 1 ELSE 0 END, 1, 2`,
      this.prisma.$queryRaw<Array<{ number: string; at: Date; taxable: Prisma.Decimal; cgst: Prisma.Decimal; sgst: Prisma.Decimal; igst: Prisma.Decimal; total: Prisma.Decimal }>>`
        SELECT i.invoice_number AS number, i.issued_at AS at, i.taxable_amount AS taxable, i.cgst_amount AS cgst, i.sgst_amount AS sgst, i.igst_amount AS igst, i.total_amount AS total
        FROM invoices i WHERE i.type = 'CREDIT_NOTE' AND i.issued_at >= ${c.start} AND i.issued_at < ${c.end} ${c.bf("i")}
        ORDER BY i.issued_at`,
      this.prisma.$queryRaw<Array<{ purchases: Prisma.Decimal | null; expenses: Prisma.Decimal | null }>>`
        SELECT (SELECT SUM(pi.tax_amount) FROM purchase_invoices pi WHERE pi.status <> 'CANCELLED' AND pi.invoice_date BETWEEN CAST(${c.from} AS date) AND CAST(${c.to} AS date) ${c.bf("pi")}) AS purchases,
               (SELECT SUM(e.tax_amount) FROM expenses e WHERE e.deleted_at IS NULL AND e.expense_date BETWEEN CAST(${c.from} AS date) AND CAST(${c.to} AS date) ${c.bf("e")}) AS expenses`,
    ]);
    const sum = <T,>(l: T[], f: (r: T) => Dec) => l.reduce((s, r) => s.plus(dec(f(r))), ZERO);
    const out = sum(rates, (r) => dec(r.cgst).plus(r.sgst).plus(r.igst));
    const cn = sum(notes, (r) => dec(r.cgst).plus(r.sgst).plus(r.igst));
    const itc = dec(input[0]?.purchases).plus(dec(input[0]?.expenses));
    const ist = (d: Date) => new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10);
    return {
      summary: [
        { label: "Output GST", value: m(out), type: "money" as const, hint: "On sales in the period" },
        { label: "Less credit notes", value: m(cn), type: "money" as const },
        { label: "Net output GST", value: m(out.minus(cn)), type: "money" as const },
        { label: "Input GST paid", value: m(itc), type: "money" as const, hint: "On supplier bills and expenses; check eligibility with your accountant" },
      ],
      sections: [
        {
          title: "Output GST by rate",
          columns: [col("rate", "GST rate"), col("taxable", "Taxable value", "money"), col("cgst", "CGST", "money"), col("sgst", "SGST", "money"), col("igst", "IGST", "money"), col("total", "Total GST", "money")],
          rows: rates.map((r) => ({ key: dec(r.rate).toFixed(2), rate: `${Number(r.rate)}%`, taxable: m(r.taxable), cgst: m(r.cgst), sgst: m(r.sgst), igst: m(r.igst), total: m(dec(r.cgst).plus(r.sgst).plus(r.igst)) })),
          totals: { rate: "Total", taxable: m(sum(rates, (r) => r.taxable)), cgst: m(sum(rates, (r) => r.cgst)), sgst: m(sum(rates, (r) => r.sgst)), igst: m(sum(rates, (r) => r.igst)), total: m(out) },
        },
        {
          title: "HSN summary",
          columns: [col("hsn", "HSN"), col("rate", "GST rate"), col("qty", "Qty", "number"), col("taxable", "Taxable value", "money"), col("tax", "GST", "money")],
          rows: hsn.map((r) => ({ key: `${r.hsn}:${r.rate}`, hsn: r.hsn ?? "Not set", rate: `${Number(r.rate)}%`, qty: n(r.qty), taxable: m(r.taxable), tax: m(r.tax) })),
        },
        {
          title: "Credit notes",
          columns: [col("number", "Credit note"), col("date", "Date", "date"), col("taxable", "Taxable value", "money"), col("cgst", "CGST", "money"), col("sgst", "SGST", "money"), col("igst", "IGST", "money"), col("total", "Total", "money")],
          rows: notes.map((r) => ({ key: r.number, number: r.number, date: ist(r.at), taxable: m(r.taxable), cgst: m(r.cgst), sgst: m(r.sgst), igst: m(r.igst), total: m(r.total) })),
          totals: notes.length ? { number: "Total", date: "", taxable: m(sum(notes, (r) => r.taxable)), cgst: m(sum(notes, (r) => r.cgst)), sgst: m(sum(notes, (r) => r.sgst)), igst: m(sum(notes, (r) => r.igst)), total: m(sum(notes, (r) => r.total)) } : undefined,
        },
      ],
      notes: ["Delivery and packaging charges carry no GST in this setup and are left out. Online refunds without a credit note are not GST adjustments here.", ...(hsn.some((r) => !r.hsn) ? ["Some products have no HSN code. Add one in the catalogue before filing."] : [])],
    };
  }

  private async purchases(c: Ctx) {
    const [rows, paid] = await Promise.all([
      this.prisma.$queryRaw<Array<{ id: string; name: string; bills: bigint; taxable: Prisma.Decimal; tax: Prisma.Decimal; total: Prisma.Decimal; paid: Prisma.Decimal }>>`
        SELECT s.id, s.name, COUNT(*) AS bills, SUM(pi.taxable_amount) AS taxable, SUM(pi.tax_amount) AS tax, SUM(pi.total_amount) AS total, SUM(pi.amount_paid) AS paid
        FROM purchase_invoices pi JOIN suppliers s ON s.id = pi.supplier_id
        WHERE pi.status <> 'CANCELLED' AND pi.invoice_date BETWEEN CAST(${c.from} AS date) AND CAST(${c.to} AS date) ${c.bf("pi")}
        GROUP BY s.id, s.name ORDER BY 6 DESC`,
      this.prisma.$queryRaw<Array<{ amount: Prisma.Decimal | null }>>`
        SELECT SUM(a.amount) AS amount FROM supplier_payment_allocations a
        JOIN supplier_payments sp ON sp.id = a.payment_id JOIN purchase_invoices pi ON pi.id = a.invoice_id
        WHERE sp.paid_at >= ${c.start} AND sp.paid_at < ${c.end} ${c.bf("pi")}`,
    ]);
    const sum = (f: (r: (typeof rows)[number]) => Dec) => rows.reduce((s, r) => s.plus(dec(f(r))), ZERO);
    const [total, owed] = [sum((r) => r.total), sum((r) => dec(r.total).minus(r.paid))];
    return {
      summary: [
        { label: "Bought", value: m(total), type: "money" as const, hint: "Supplier bills dated in the period, with GST" },
        { label: "GST on purchases", value: m(sum((r) => r.tax)), type: "money" as const },
        { label: "Paid to suppliers", value: m(paid[0]?.amount), type: "money" as const, hint: "Payments made in the period, for any bill" },
        { label: "Still owed on these bills", value: m(owed), type: "money" as const },
      ],
      sections: [
        {
          title: "By supplier",
          columns: [col("name", "Supplier"), col("bills", "Bills", "number"), col("taxable", "Before GST", "money"), col("tax", "GST", "money"), col("total", "Total", "money"), col("paid", "Paid", "money"), col("owed", "Owed", "money")],
          rows: rows.map((r) => ({ key: r.id, name: r.name, bills: n(r.bills), taxable: m(r.taxable), tax: m(r.tax), total: m(r.total), paid: m(r.paid), owed: m(dec(r.total).minus(r.paid)) })),
          totals: { name: "Total", bills: rows.reduce((s, r) => s + n(r.bills), 0), taxable: m(sum((r) => r.taxable)), tax: m(sum((r) => r.tax)), total: m(total), paid: m(sum((r) => r.paid)), owed: m(owed) },
        },
      ],
    };
  }

  private async expenses(c: Ctx) {
    const [cats, periods] = await Promise.all([
      this.prisma.$queryRaw<Array<{ id: string; name: string; count: bigint; amount: Prisma.Decimal; tax: Prisma.Decimal }>>`
        SELECT ec.id, ec.name, COUNT(*) AS count, SUM(e.amount) AS amount, SUM(e.tax_amount) AS tax
        FROM expenses e JOIN expense_categories ec ON ec.id = e.category_id
        WHERE e.deleted_at IS NULL AND e.expense_date BETWEEN CAST(${c.from} AS date) AND CAST(${c.to} AS date) ${c.bf("e")}
        GROUP BY ec.id, ec.name ORDER BY 4 DESC`,
      this.prisma.$queryRaw<Array<{ p: string; amount: Prisma.Decimal }>>`
        SELECT x.p, SUM(x.amount) AS amount FROM (
          SELECT ${this.dateBucket(c, Prisma.sql`e.expense_date`)} AS p, e.amount
          FROM expenses e WHERE e.deleted_at IS NULL AND e.expense_date BETWEEN CAST(${c.from} AS date) AND CAST(${c.to} AS date) ${c.bf("e")}
        ) x GROUP BY x.p`,
    ]);
    const total = cats.reduce((s, r) => s.plus(r.amount), ZERO);
    const tax = cats.reduce((s, r) => s.plus(r.tax), ZERO);
    const by = new Map(periods.map((r) => [r.p, r.amount]));
    return {
      summary: [
        { label: "Expenses before GST", value: m(total), type: "money" as const },
        { label: "GST on expenses", value: m(tax), type: "money" as const },
        { label: "Entries", value: cats.reduce((s, r) => s + n(r.count), 0), type: "number" as const },
        { label: "Biggest category", value: cats[0]?.name ?? null, type: "text" as const },
      ],
      sections: [
        {
          title: "By category",
          columns: [col("name", "Category"), col("count", "Entries", "number"), col("amount", "Before GST", "money"), col("tax", "GST", "money"), col("total", "Total", "money"), col("share", "Share", "percent")],
          rows: cats.map((r) => ({ key: r.id, name: r.name, count: n(r.count), amount: m(r.amount), tax: m(r.tax), total: m(dec(r.amount).plus(r.tax)), share: pct(r.amount, total) })),
          totals: { name: "Total", count: cats.reduce((s, r) => s + n(r.count), 0), amount: m(total), tax: m(tax), total: m(total.plus(tax)), share: total.isZero() ? null : 100 },
        },
        {
          title: "By period",
          columns: [col("period", "Period", c.groupBy === "day" ? "date" : "text"), col("amount", "Before GST", "money")],
          rows: this.periods(c).map(({ key, label }) => ({ key, period: label, amount: m(by.get(key)) })),
        },
      ],
    };
  }

  private async profitLoss(c: Ctx) {
    const [rev, ref, cogs, waste, exp] = await Promise.all([
      this.prisma.$queryRaw<Array<{ sales: Prisma.Decimal | null; charges: Prisma.Decimal | null }>>`
        WITH d AS (${this.docs(c)}) SELECT SUM(d.taxable_amount + d.round_off) AS sales, SUM(d.charges) AS charges FROM d`,
      this.prisma.$queryRaw<Array<{ amount: Prisma.Decimal | null }>>`WITH r AS (${this.refunds(c)}) SELECT SUM(r.ex_tax) AS amount FROM r`,
      this.cogsByVariant(c),
      this.wastage(c),
      this.prisma.$queryRaw<Array<{ name: string; amount: Prisma.Decimal }>>`
        SELECT ec.name, SUM(e.amount) AS amount FROM expenses e JOIN expense_categories ec ON ec.id = e.category_id
        WHERE e.deleted_at IS NULL AND e.expense_date BETWEEN CAST(${c.from} AS date) AND CAST(${c.to} AS date) ${c.bf("e")}
        GROUP BY ec.name ORDER BY 2 DESC`,
    ]);
    const sales = dec(rev[0]?.sales);
    const charges = dec(rev[0]?.charges);
    const refunds = dec(ref[0]?.amount);
    const netRevenue = sales.plus(charges).minus(refunds);
    const gross = netRevenue.minus(cogs.total);
    const wasted = dec(waste.summary[0]!.value as string);
    const expenses = exp.reduce((s, r) => s.plus(r.amount), ZERO);
    const net = gross.minus(wasted).minus(expenses);
    const line = (key: string, label: string, amount: Prisma.Decimal | null, bold = false): Record<string, Cell> => ({ key, line: label, amount: amount === null ? null : m(amount), share: amount === null ? null : pct(amount, netRevenue), bold: bold ? 1 : 0 });
    return {
      summary: [
        { label: "Net sales", value: m(netRevenue), type: "money" as const, hint: "Before GST, after refunds" },
        { label: "Gross profit", value: m(gross), type: "money" as const, hint: `${pct(gross, netRevenue) ?? 0}% of net sales` },
        { label: "Expenses and wastage", value: m(expenses.plus(wasted)), type: "money" as const },
        { label: "Net profit", value: m(net), type: "money" as const, hint: `${pct(net, netRevenue) ?? 0}% of net sales` },
      ],
      sections: [
        {
          title: "Statement",
          columns: [col("line", "Line"), col("amount", "Amount", "money"), col("share", "Of net sales", "percent")],
          rows: [
            line("sales", "Sales before GST", sales),
            line("charges", "Delivery and packaging charges", charges),
            line("refunds", "Less refunds (before GST)", refunds.negated()),
            line("net_sales", "Net sales", netRevenue, true),
            line("cogs", "Less cost of goods sold", cogs.total.negated()),
            line("gross", "Gross profit", gross, true),
            line("wastage", "Less wastage", wasted.negated()),
            ...exp.map((r) => line(`exp:${r.name}`, `Less ${r.name.toLowerCase()}`, dec(r.amount).negated())),
            line("net", "Net profit", net, true),
          ],
        },
      ],
      notes: ["Expenses are before GST. Salaries count only when recorded as an expense.", ...this.costNote(cogs.missing)],
    };
  }
}
