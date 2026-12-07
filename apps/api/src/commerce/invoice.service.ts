import { Injectable } from "@nestjs/common";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { INDIAN_STATES } from "@erp/shared-types";
import { AppException } from "../common/errors";
import { PrismaService } from "../common/prisma.service";

const A4: [number, number] = [595.28, 841.89];
const M = 40;

/** Helvetica can't draw ₹ or most non-Latin text: keep invoices to plain characters. */
function plain(s: string | null | undefined): string {
  return (s ?? "").replace(/₹/g, "Rs.").replace(/[^\x20-\x7E]/g, "?");
}

const dateFmt = new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

/** GST tax invoice for a delivered online order, rendered on request (the data is the record; the PDF is a view). */
@Injectable()
export class InvoiceService {
  constructor(private readonly prisma: PrismaService) {}

  async pdfForOrder(orderId: string): Promise<{ filename: string; bytes: Uint8Array }> {
    const invoice = await this.prisma.invoice.findFirst({
      where: { orderId, type: "ONLINE_ORDER" },
      include: { branch: true, order: { include: { items: { include: { addons: true, cakeCustomization: true } }, customer: { select: { fullName: true, phone: true, email: true } } } } },
    });
    if (!invoice || !invoice.order) throw new AppException("INVOICE_NOT_READY", "The invoice is issued once the order is delivered", 404);
    const settings = await this.prisma.businessSettings.findFirst();
    const order = invoice.order;
    const doc = await PDFDocument.create();
    doc.setTitle(`Tax invoice ${invoice.invoiceNumber}`);
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    let page = doc.addPage(A4);
    let y = A4[1] - M;

    const text = (s: string, x: number, size = 9, f: PDFFont = font, pg: PDFPage = page) => pg.drawText(plain(s), { x, y, size, font: f, color: rgb(0.1, 0.1, 0.1) });
    const right = (s: string, xRight: number, size = 9, f: PDFFont = font) => text(s, xRight - f.widthOfTextAtSize(plain(s), size), size, f);
    const line = () => page.drawLine({ start: { x: M, y: y + 4 }, end: { x: A4[0] - M, y: y + 4 }, thickness: 0.5, color: rgb(0.75, 0.75, 0.75) });
    const down = (n = 13) => {
      y -= n;
      if (y < M + 60) {
        page = doc.addPage(A4);
        y = A4[1] - M;
      }
    };

    // Seller
    text(settings?.legalName ?? settings?.businessName ?? invoice.branch.name, M, 15, bold);
    right("TAX INVOICE", A4[0] - M, 13, bold);
    down(16);
    text(`${invoice.branch.addressLine1}${invoice.branch.addressLine2 ? `, ${invoice.branch.addressLine2}` : ""}, ${invoice.branch.city}, ${invoice.branch.state} ${invoice.branch.pincode}`, M);
    right(`Invoice no: ${invoice.invoiceNumber}`, A4[0] - M, 9, bold);
    down();
    const gstin = invoice.branch.gstin ?? settings?.gstin;
    text(`GSTIN: ${gstin ?? "not registered"}${settings?.fssaiLicenseNo ? `    FSSAI: ${settings.fssaiLicenseNo}` : ""}`, M);
    right(`Date: ${dateFmt.format(invoice.issuedAt)}`, A4[0] - M);
    down();
    const pos = INDIAN_STATES.find((s) => s.code === invoice.placeOfSupply);
    text(`Order: ${order.orderNumber}`, M);
    right(`Place of supply: ${pos ? `${pos.name} (${pos.code})` : invoice.placeOfSupply}`, A4[0] - M);
    down(22);

    // Buyer
    text("Billed to", M, 9, bold);
    down();
    text(order.customer.fullName ?? "Customer", M);
    down();
    const addr = order.deliveryAddress as { addressLine1: string; addressLine2?: string | null; city: string; state: string; pincode: string } | null;
    if (addr) {
      text(`${addr.addressLine1}${addr.addressLine2 ? `, ${addr.addressLine2}` : ""}, ${addr.city}, ${addr.state} ${addr.pincode}`, M);
      down();
    } else {
      text("Picked up at the store", M);
      down();
    }
    if (order.customer.phone) {
      text(order.customer.phone, M);
      down();
    }
    down(10);

    // Items
    const cols = { item: M, hsn: 280, qty: 330, rate: 385, taxable: 450, gst: 500, total: A4[0] - M };
    text("Item", cols.item, 8, bold);
    text("HSN", cols.hsn, 8, bold);
    right("Qty", cols.qty + 20, 8, bold);
    right("Rate", cols.rate + 40, 8, bold);
    right("Taxable", cols.taxable + 40, 8, bold);
    right("GST", cols.gst + 40, 8, bold);
    right("Amount", cols.total, 8, bold);
    down(6);
    line();
    down(8);
    for (const it of order.items) {
      const name = `${it.productName} (${it.variantName})`;
      text(name.length > 48 ? `${name.slice(0, 47)}...` : name, cols.item, 8);
      text(it.hsnCode ?? "-", cols.hsn, 8);
      right(String(it.quantity), cols.qty + 20, 8);
      right(it.unitPrice.plus(it.addonsTotal).plus(it.customizationCharge).toFixed(2), cols.rate + 40, 8);
      right(it.taxableAmount.toFixed(2), cols.taxable + 40, 8);
      right(`${it.taxRate.toFixed(0)}%`, cols.gst + 40, 8);
      right(it.lineTotal.toFixed(2), cols.total, 8);
      down(11);
      const extras = [...it.addons.map((a) => `+ ${a.name}${a.quantity > 1 ? ` x${a.quantity}` : ""}`), ...(it.cakeCustomization ? [`${it.cakeCustomization.flavour}, ${it.cakeCustomization.weightKg.toFixed(2)} kg, ${it.cakeCustomization.shape}${it.cakeCustomization.isEggless ? ", eggless" : ""}`] : [])];
      for (const e of extras) {
        text(e, cols.item + 8, 7);
        down(10);
      }
    }
    line();
    down(10);

    const totals: Array<[string, string]> = [
      ["Item total", order.subtotal.toFixed(2)],
      ...(order.discountTotal.gt(0) ? ([[`Coupon ${order.couponCode ?? ""}`, `-${order.discountTotal.toFixed(2)}`]] as Array<[string, string]>) : []),
      ...(order.loyaltyDiscount.gt(0) ? ([["Reward points", `-${order.loyaltyDiscount.toFixed(2)}`]] as Array<[string, string]>) : []),
      ["Taxable value", invoice.taxableAmount.toFixed(2)],
      ...(invoice.igstAmount.gt(0)
        ? ([["IGST", invoice.igstAmount.toFixed(2)]] as Array<[string, string]>)
        : ([
            ["CGST", invoice.cgstAmount.toFixed(2)],
            ["SGST", invoice.sgstAmount.toFixed(2)],
          ] as Array<[string, string]>)),
      ...(order.deliveryCharge.gt(0) ? ([["Delivery", order.deliveryCharge.toFixed(2)]] as Array<[string, string]>) : []),
      ...(!order.roundOff.isZero() ? ([["Round off", order.roundOff.toFixed(2)]] as Array<[string, string]>) : []),
    ];
    for (const [k, v] of totals) {
      right(k, 470, 9);
      right(v, A4[0] - M, 9);
      down();
    }
    down(4);
    right("Total (Rs.)", 470, 11, bold);
    right(invoice.totalAmount.toFixed(2), A4[0] - M, 11, bold);
    down(24);
    const paidBy = order.paymentProvider === "RAZORPAY" ? "Paid online" : order.paymentProvider === "CASH_ON_DELIVERY" ? "Cash on delivery" : "Paid at store";
    text(`${paidBy}. ${settings?.pricesIncludeTax === false ? "" : "Prices include GST."}`, M, 8);
    down();
    const footer = (settings?.invoiceConfig as { footerNote?: string } | null)?.footerNote;
    if (footer) text(footer, M, 8);
    down();
    text("This is a computer generated invoice and does not need a signature.", M, 7);

    return { filename: `${invoice.invoiceNumber.replace(/\//g, "-")}.pdf`, bytes: await doc.save() };
  }
}
