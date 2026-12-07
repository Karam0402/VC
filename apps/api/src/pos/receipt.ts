/**
 * Thermal receipt layout for 58 mm (32 characters) and 80 mm (48 characters) printers.
 * The same lines are sent as plain text (for the browser print view) and as ESC/POS bytes
 * (for a direct printer bridge). Text is ASCII only: thermal code pages have no ₹ sign.
 */
import type { SaleRow } from "./pos.service";

export interface ReceiptContext {
  businessName: string;
  legalName: string | null;
  gstin: string | null;
  fssai: string | null;
  branch: {
    name: string;
    addressLine1: string;
    addressLine2: string | null;
    city: string;
    pincode: string;
    phone: string | null;
  };
  footer: string | null;
  reprint: boolean;
}

type Line = { text: string; bold?: boolean; center?: boolean; big?: boolean };

const ascii = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/₹/g, "Rs.")
    .replace(/[^\x20-\x7E]/g, "");

function wrap(text: string, width: number): string[] {
  const words = ascii(text).split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let cur = "";
  for (const w of words) {
    if (w.length > width) {
      if (cur) out.push(cur);
      for (let i = 0; i < w.length; i += width) out.push(w.slice(i, i + width));
      cur = "";
    } else if ((cur ? cur.length + 1 : 0) + w.length > width) {
      out.push(cur);
      cur = w;
    } else cur = cur ? `${cur} ${w}` : w;
  }
  if (cur) out.push(cur);
  return out.length ? out : [""];
}

const lr = (left: string, right: string, width: number) => {
  const l = ascii(left);
  const r = ascii(right);
  const space = width - l.length - r.length;
  return space >= 1
    ? l + " ".repeat(space) + r
    : `${l.slice(0, Math.max(0, width - r.length - 1))} ${r}`;
};
const amt = (v: string | number) => Number(v).toFixed(2);
const IST = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: true,
});

export function receiptLines(
  sale: SaleRow,
  ctx: ReceiptContext,
  widthMm: 58 | 80,
): Line[] {
  const W = widthMm === 58 ? 32 : 48;
  const rule = "-".repeat(W);
  const L: Line[] = [];
  const center = (t: string, o: Partial<Line> = {}) =>
    wrap(t, o.big ? Math.floor(W / 2) : W).forEach((x) =>
      L.push({ text: x, center: true, ...o }),
    );
  const row = (a: string, b: string, o: Partial<Line> = {}) =>
    L.push({ text: lr(a, b, W), ...o });

  center(ctx.businessName, { bold: true, big: true });
  if (ctx.legalName && ctx.legalName !== ctx.businessName)
    center(ctx.legalName);
  center(
    [
      ctx.branch.addressLine1,
      ctx.branch.addressLine2,
      `${ctx.branch.city} ${ctx.branch.pincode}`,
    ]
      .filter(Boolean)
      .join(", "),
  );
  if (ctx.branch.phone) center(`Ph: ${ctx.branch.phone}`);
  if (ctx.gstin) center(`GSTIN: ${ctx.gstin}`);
  if (ctx.fssai) center(`FSSAI: ${ctx.fssai}`);
  L.push({ text: rule });
  center(
    sale.status === "CANCELLED"
      ? "CANCELLED BILL"
      : ctx.gstin
        ? "TAX INVOICE"
        : "BILL OF SUPPLY",
    { bold: true },
  );
  if (ctx.reprint) center("(DUPLICATE)");
  row(`Bill: ${sale.billNumber ?? "HELD"}`, "");
  row(IST.format(sale.completedAt ?? sale.createdAt), "");
  row(
    `Cashier: ${sale.cashier.user.fullName ?? "-"}`,
    sale.session.terminal.name,
  );
  if (sale.customerName || sale.customerPhone)
    row(
      `Customer: ${sale.customerName ?? ""}`,
      sale.customerPhone ? sale.customerPhone.replace(/^\+91/, "") : "",
    );
  L.push({ text: rule });

  // Items: name on its own line(s), then qty x rate and amount.
  row("Item", "Amount", { bold: true });
  for (const i of sale.items) {
    const name =
      i.variantName && i.variantName !== "Regular"
        ? `${i.productName} (${i.variantName})`
        : i.productName;
    wrap(name, W).forEach((t) => L.push({ text: t }));
    for (const a of i.addons as Array<{ name: string; quantity: number }>)
      L.push({
        text: ascii(
          `  + ${a.name}${a.quantity > 1 ? ` x${a.quantity}` : ""}`,
        ).slice(0, W),
      });
    row(
      `  ${Number(i.quantity)} x ${amt(i.unitPrice.toFixed(2))}`,
      amt(i.lineSubtotal.toFixed(2)),
    );
  }
  L.push({ text: rule });
  row("Subtotal", amt(sale.subtotal.toFixed(2)));
  if (Number(sale.discountTotal) > 0)
    row(
      `Discount${sale.coupon ? ` (${sale.coupon.code})` : ""}`,
      `-${amt(sale.discountTotal.toFixed(2))}`,
    );

  // GST summary by rate (CGST + SGST halves for counter sales).
  const byRate = new Map<
    number,
    { taxable: number; cgst: number; sgst: number; igst: number }
  >();
  for (const i of sale.items) {
    const k = Number(i.taxRate);
    const cur = byRate.get(k) ?? { taxable: 0, cgst: 0, sgst: 0, igst: 0 };
    cur.taxable += Number(i.taxableAmount);
    cur.cgst += Number(i.cgstAmount);
    cur.sgst += Number(i.sgstAmount);
    cur.igst += Number(i.igstAmount);
    byRate.set(k, cur);
  }
  for (const [rate, v] of [...byRate].sort((a, b) => a[0] - b[0])) {
    if (rate === 0) continue;
    if (v.igst > 0) row(`IGST ${rate}% on ${amt(v.taxable)}`, amt(v.igst));
    else {
      row(`CGST ${rate / 2}% on ${amt(v.taxable)}`, amt(v.cgst));
      row(`SGST ${rate / 2}% on ${amt(v.taxable)}`, amt(v.sgst));
    }
  }
  if (Number(sale.roundOff) !== 0)
    row("Round off", amt(sale.roundOff.toFixed(2)));
  L.push({ text: rule });
  row("TOTAL Rs.", amt(sale.grandTotal.toFixed(2)), { bold: true });
  L.push({ text: rule });
  for (const p of sale.payments)
    row(
      `Paid ${p.method === "CASH" ? "cash" : p.method}${p.reference ? ` ${p.reference}` : ""}`,
      amt(p.amount.toFixed(2)),
    );
  if (Number(sale.changeReturned) > 0)
    row("Change", amt(sale.changeReturned.toFixed(2)));
  for (const r of sale.refunds)
    row(
      `Refund ${r.creditNoteNumber ?? ""}`.trim(),
      `-${amt(r.amount.toFixed(2))}`,
    );
  if (sale.loyaltyPointsEarned > 0)
    row("Points earned", String(sale.loyaltyPointsEarned));
  if (sale.cancelReason && sale.status === "CANCELLED")
    wrap(`Cancelled: ${sale.cancelReason}`, W).forEach((t) =>
      L.push({ text: t }),
    );
  L.push({ text: "" });
  center(ctx.footer || "Thank you! Visit again.");
  return L;
}

export function receiptText(lines: Line[], widthMm: 58 | 80): string {
  const W = widthMm === 58 ? 32 : 48;
  return lines
    .map((l) =>
      l.center ? l.text.padStart(Math.floor((W + l.text.length) / 2)) : l.text,
    )
    .join("\n");
}

/** ESC/POS: init, per-line alignment and emphasis, feed, partial cut; optionally open the cash drawer first. */
export function receiptEscPos(
  lines: Line[],
  opts: { openDrawer: boolean },
): Uint8Array {
  const out: number[] = [];
  const push = (...b: number[]) => out.push(...b);
  push(0x1b, 0x40); // ESC @ init
  if (opts.openDrawer) push(0x1b, 0x70, 0x00, 0x19, 0xfa); // ESC p 0: drawer kick, pin 2
  for (const l of lines) {
    push(0x1b, 0x61, l.center ? 0x01 : 0x00); // align
    push(0x1b, 0x45, l.bold ? 0x01 : 0x00); // emphasis
    push(0x1d, 0x21, l.big ? 0x11 : 0x00); // double width+height
    for (const ch of ascii(l.text)) push(ch.charCodeAt(0));
    push(0x0a);
  }
  push(0x1b, 0x61, 0x00, 0x1d, 0x21, 0x00, 0x1b, 0x45, 0x00);
  push(0x1b, 0x64, 0x04); // feed 4 lines
  push(0x1d, 0x56, 0x42, 0x00); // GS V B 0: partial cut
  return Uint8Array.from(out);
}
