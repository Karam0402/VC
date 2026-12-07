/**
 * Point of sale (counter billing) endpoints, used by the till screen in apps/web/admin.
 * The API prices every bill from the catalogue and checks every permission again.
 */
import type { z } from "zod";
import type {
  cancelPosSaleSchema,
  createPosSaleSchema,
  posCartSchema,
  posRefundSchema,
} from "@erp/validation";
import type { HttpClient } from "./client";
import type { PageMeta } from "./types";

type Data<T> = { data: T };
type In<S extends z.ZodType> = z.input<S>;

export type PosPaymentMethod = "CASH" | "UPI" | "CARD" | "WALLET" | "OTHER";
export type PosSaleStatus = "HELD" | "COMPLETED" | "CANCELLED" | "REFUNDED";
export type PosCartInput = In<typeof posCartSchema>;
export type PosSaleInput = In<typeof createPosSaleSchema> & {
  resumeHeldId?: string;
};
export type PosRefundInput = In<typeof posRefundSchema>;
export type PosCancelInput = In<typeof cancelPosSaleSchema>;

export interface PosBootstrap {
  branchId: string;
  terminals: Array<{
    id: string;
    code: string;
    name: string;
    paperWidthMm: 58 | 80;
    openBy: string | null;
  }>;
  session: {
    id: string;
    terminalId: string;
    terminal: string;
    openedAt: string;
    openingCash: string;
  } | null;
  hasPin: boolean;
  can: {
    discount: boolean;
    cancel: boolean;
    refund: boolean;
    cashMovement: boolean;
    closeShift: boolean;
  };
  loyalty: { pointValue: string; pointsPerRupee: number };
}

export interface PosProduct {
  id: string;
  name: string;
  category: { id: string; name: string };
  dietType: string;
  imageUrl: string | null;
  taxRate: number;
  variants: Array<{
    id: string;
    name: string;
    sku: string;
    barcode: string | null;
    price: string;
    mrp: string;
  }>;
  addons: Array<{
    id: string;
    groupName: string | null;
    name: string;
    price: string;
    maxQuantity: number;
  }>;
}
export interface PosCatalog {
  categories: Array<{ id: string; name: string }>;
  products: PosProduct[];
}

export interface PosCustomer {
  id: string;
  fullName: string | null;
  phone: string | null;
  loyaltyBalance: number;
  status?: string;
}

export interface PosQuote {
  lines: Array<{
    variantId: string;
    productName: string;
    variantName: string;
    quantity: number;
    unitPrice: string;
    addons: Array<{ name: string; quantity: number; unitPrice: string }>;
    taxRate: number;
    discount: string;
    lineTotal: string;
  }>;
  totals: {
    subtotal: string;
    couponDiscount: string;
    manualDiscount: string;
    loyaltyDiscount: string;
    taxable: string;
    cgst: string;
    sgst: string;
    igst: string;
    tax: string;
    roundOff: string;
    total: string;
  };
  coupon: string | null;
  customer: PosCustomer | null;
  loyalty: { redeemed: number; willEarn: number };
}

export interface PosSaleItem {
  id: string;
  variantId: string | null;
  productName: string;
  variantName: string | null;
  sku: string | null;
  quantity: number;
  unitPrice: string;
  addons: Array<{
    addonId: string;
    name: string;
    quantity: number;
    unitPrice: string;
  }>;
  taxRate: number;
  discount: string;
  lineTotal: string;
}
export interface PosSale {
  id: string;
  billNumber: string | null;
  status: PosSaleStatus;
  holdLabel: string | null;
  sessionId: string;
  terminal: string;
  cashier: string | null;
  customer: {
    id: string | null;
    name: string | null;
    phone: string | null;
  } | null;
  coupon: string | null;
  manualDiscountReason: string | null;
  items: PosSaleItem[];
  totals: {
    subtotal: string;
    discount: string;
    taxable: string;
    cgst: string;
    sgst: string;
    igst: string;
    tax: string;
    roundOff: string;
    total: string;
    tendered: string;
    change: string;
    refunded: string;
  };
  payments: Array<{
    method: PosPaymentMethod;
    amount: string;
    reference: string | null;
  }>;
  refunds: Array<{
    id: string;
    amount: string;
    method: PosPaymentMethod | null;
    reason: string | null;
    creditNoteNumber: string | null;
    items: Array<{ itemId: string; quantity: number }>;
    createdAt: string;
  }>;
  loyaltyPointsEarned: number;
  cancelReason: string | null;
  createdAt: string;
  completedAt: string | null;
  cancelledAt: string | null;
}

export interface PosTotals {
  bills: number;
  held: number;
  gross: string;
  discounts: string;
  taxable: string;
  cgst: string;
  sgst: string;
  igst: string;
  roundOff: string;
  netSales: string;
  byMethod: Array<{ method: PosPaymentMethod; amount: string; count: number }>;
  cancelled: { count: number; amount: string };
  refunds: {
    count: number;
    amount: string;
    byMethod: Array<{ method: string; amount: string }>;
  };
  topItems: Array<{ name: string; quantity: number; amount: string }>;
}
export interface PosShiftReport extends PosTotals {
  sessionId: string;
  terminal: string;
  cashier: string | null;
  openedAt: string;
  closedAt: string | null;
  status: "OPEN" | "CLOSED";
  cash: {
    opening: string;
    sales: string;
    refunds: string;
    payIns: string;
    payOuts: string;
    expected: string;
    counted: string | null;
    variance: string | null;
  };
}
export interface PosDayReport extends PosTotals {
  date: string;
  openShifts: number;
  shifts: Array<{
    id: string;
    terminal: string;
    cashier: string | null;
    status: "OPEN" | "CLOSED";
    openedAt: string;
    closedAt: string | null;
    openingCash: string;
    expectedCash: string | null;
    countedCash: string | null;
    variance: string | null;
  }>;
}
export interface PosReceipt {
  width: 58 | 80;
  text: string;
  lines: string[];
}

export function createPosApi(http: HttpClient) {
  const unwrap = <T>(p: Promise<Data<T>>) => p.then((r) => r.data);
  const get = <T>(
    path: string,
    query?: Record<string, string | number | boolean | undefined | null>,
  ) => unwrap(http.request<Data<T>>(path, { query }));
  const post = <T>(path: string, body: unknown, idempotencyKey?: string) =>
    unwrap(
      http.request<Data<T>>(path, { method: "POST", body, idempotencyKey }),
    );
  return {
    bootstrap: () => get<PosBootstrap>("/pos/bootstrap"),
    catalog: () => get<PosCatalog>("/pos/catalog"),
    setPin: (body: { pin: string; currentPassword: string }) =>
      http.request<void>("/pos/my-pin", { method: "PUT", body }),
    customers: {
      find: (q: string) => get<PosCustomer[]>("/pos/customers", { q }),
      create: (body: { phone: string; fullName: string }) =>
        post<PosCustomer>("/pos/customers", body),
    },
    sessions: {
      open: (body: { terminalId: string; openingCash: string }) =>
        post<{
          id: string;
          terminalId: string;
          openedAt: string;
          openingCash: string;
        }>("/pos/sessions", body),
      report: (id: string) => get<PosShiftReport>(`/pos/sessions/${id}/report`),
      cash: (
        id: string,
        body: { type: "PAY_IN" | "PAY_OUT"; amount: string; reason: string },
      ) => post<{ id: string }>(`/pos/sessions/${id}/cash`, body),
      close: (id: string, body: { countedCash: string; notes?: string }) =>
        post<PosShiftReport>(`/pos/sessions/${id}/close`, body),
    },
    quote: (body: PosCartInput) => post<PosQuote>("/pos/quote", body),
    sales: {
      create: (body: PosSaleInput, idempotencyKey: string) =>
        post<PosSale>("/pos/sales", body, idempotencyKey),
      list: (
        query: {
          sessionId?: string;
          status?: PosSaleStatus;
          date?: string;
          q?: string;
          page?: number;
          pageSize?: number;
        } = {},
      ) =>
        http.request<{ data: PosSale[]; meta: PageMeta }>("/pos/sales", {
          query,
        }),
      get: (id: string) => get<PosSale>(`/pos/sales/${id}`),
      discard: (id: string) =>
        http.request<void>(`/pos/sales/${id}`, { method: "DELETE" }),
      cancel: (id: string, body: PosCancelInput) =>
        post<PosSale>(`/pos/sales/${id}/cancel`, body),
      refund: (id: string, body: PosRefundInput) =>
        post<{
          refund: {
            id: string;
            amount: string;
            method: PosPaymentMethod;
            creditNoteNumber: string | null;
          };
          sale: PosSale;
        }>(`/pos/sales/${id}/refunds`, body),
      receipt: (
        id: string,
        opts: { width?: 58 | 80; reprint?: boolean } = {},
      ) =>
        get<PosReceipt>(`/pos/sales/${id}/receipt`, {
          width: opts.width ? String(opts.width) : undefined,
          reprint: opts.reprint ? "1" : undefined,
        }),
      /** Raw ESC/POS bytes for a printer bridge (USB/network printer helper on the till PC). */
      escpos: (id: string, opts: { width?: 58 | 80; reprint?: boolean } = {}) =>
        http.blob(
          `/pos/sales/${id}/receipt?format=escpos${opts.width ? `&width=${opts.width}` : ""}${opts.reprint ? "&reprint=1" : ""}`,
        ),
    },
    dayReport: (date?: string) =>
      get<PosDayReport>("/pos/reports/day", { date }),
  };
}
export type PosApi = ReturnType<typeof createPosApi>;
