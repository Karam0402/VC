/**
 * Back-of-house endpoints: stock, purchasing, production and the kitchen display.
 * Quantities and money come back as decimal strings; never do arithmetic on them as floats for storage.
 */
import type { z } from "zod";
import type {
  completeProductionSchema,
  goodsReceiptSchema,
  inventoryItemSchema,
  productionOrderSchema,
  purchaseInvoiceSchema,
  purchaseOrderSchema,
  receiveTransferSchema,
  recipeSchema,
  stockAdjustmentSchema,
  stockCountSchema,
  supplierPaymentSchema,
  supplierSchema,
  transferSchema,
  updateInventoryItemSchema,
  updatePurchaseOrderSchema,
  updateSupplierSchema,
  wastageSchema,
} from "@erp/validation";
import type { HttpClient } from "./client";
import type { PageMeta } from "./types";

type Data<T> = { data: T };
type In<S extends z.ZodType> = z.input<S>;
type Query = Record<string, string | number | boolean | undefined | null>;

export type InventoryKind = "FINISHED_PRODUCT" | "RAW_MATERIAL" | "PACKAGING";
export type MeasureUnit = "PIECE" | "GRAM" | "KILOGRAM" | "MILLILITRE" | "LITRE" | "PACKET" | "BOX" | "DOZEN";
export type WastageReason = "BURNT" | "DAMAGED" | "EXPIRED" | "QUALITY_REJECTED" | "SPILLAGE" | "OVER_PRODUCTION" | "OTHER";

export interface StockItem {
  id: string;
  kind: InventoryKind;
  name: string;
  sku: string;
  unit: MeasureUnit;
  unitLabel: string;
  category: string | null;
  productVariantId: string | null;
  onHand: string;
  available: string;
  reorderLevel: string;
  reorderQuantity: string | null;
  low: boolean;
  isPerishable: boolean;
  shelfLifeHours: number | null;
  nearExpiryHours: number;
  nearExpiry: string;
  expired: string;
  averageCost: string | null;
  lastPurchasePrice: string | null;
  stockValue: string | null;
  isActive: boolean;
}

export interface StockMovement {
  id: string;
  at: string;
  type: string;
  quantity: string;
  balanceAfter: string;
  batch: string | null;
  unitCost: string | null;
  reference: { type: string | null; id: string | null };
  reason: string | null;
  by: string | null;
  item?: { id: string; name: string; unitLabel: string };
}

export interface StockBatchRow {
  id: string;
  batchNumber: string;
  manufacturedAt: string | null;
  expiresAt: string | null;
  remaining: string;
  initial: string;
  unitCost: string | null;
  quarantined: boolean;
  expired: boolean;
}

export interface StockItemDetail extends StockItem {
  ingredient: { category: string | null; isAllergen: boolean; containsEgg: boolean; storageNotes: string | null; defaultSupplier: { id: string; name: string } | null } | null;
  batches: StockBatchRow[];
  movements: StockMovement[];
}

export interface ExpiringBatch {
  id: string;
  item: { id: string; name: string; unitLabel: string };
  batchNumber: string;
  expiresAt: string;
  expired: boolean;
  remaining: string;
  value: string;
}

export interface StockTransfer {
  id: string;
  transferNumber: string;
  status: "DRAFT" | "IN_TRANSIT" | "RECEIVED" | "CANCELLED";
  from: { id: string; name: string };
  to: { id: string; name: string };
  notes: string | null;
  dispatchedAt: string | null;
  receivedAt: string | null;
  createdAt: string;
  items: Array<{ inventoryItemId: string; name: string; unitLabel: string; quantity: string; receivedQuantity: string | null }>;
}

export interface Supplier {
  id: string;
  name: string;
  contactPerson: string | null;
  phone: string | null;
  email: string | null;
  gstin: string | null;
  address: string | null;
  paymentTermsDays: number;
  openingBalance: string;
  notes: string | null;
  isActive: boolean;
  outstanding: string;
}

export interface PurchaseInvoice {
  id: string;
  supplier: { id: string; name: string };
  goodsReceipt: { id: string; grnNumber: string } | null;
  invoiceNumber: string;
  invoiceDate: string;
  dueDate: string | null;
  taxableAmount: string;
  taxAmount: string;
  total: string;
  paid: string;
  due: string;
  status: "UNPAID" | "PARTIALLY_PAID" | "PAID" | "CANCELLED";
  overdue: boolean;
  documentUrl: string | null;
}

export interface SupplierPayment {
  id: string;
  supplierId: string;
  amount: string;
  method: "CASH" | "UPI" | "NET_BANKING" | "CARD" | "OTHER";
  reference: string | null;
  paidAt: string;
  notes: string | null;
  unallocated: string;
  allocations: Array<{ invoiceId: string; invoiceNumber: string; amount: string }>;
}

export interface SupplierDetail extends Supplier {
  invoices: PurchaseInvoice[];
  payments: SupplierPayment[];
}

export type PurchaseOrderStatus = "DRAFT" | "SENT" | "PARTIALLY_RECEIVED" | "RECEIVED" | "CANCELLED";
export interface PurchaseOrder {
  id: string;
  poNumber: string;
  status: PurchaseOrderStatus;
  supplier: { id: string; name: string };
  orderDate: string;
  expectedDate: string | null;
  notes: string | null;
  subtotal: string;
  taxTotal: string;
  total: string;
  items: Array<{ id: string; inventoryItemId: string; name: string; sku: string; unitLabel: string; quantity: string; receivedQuantity: string; unitPrice: string; taxRate: number; lineTotal: string }>;
  receipts: Array<{ id: string; grnNumber: string; receivedAt: string }>;
  createdAt: string;
}

export interface GoodsReceipt {
  id: string;
  grnNumber: string;
  supplier: { id: string; name: string };
  purchaseOrder: { id: string; poNumber: string } | null;
  receivedAt: string;
  notes: string | null;
  value: string;
  invoices: Array<{ id: string; invoiceNumber: string }>;
  items: Array<{ inventoryItemId: string; name: string; unitLabel: string; quantity: string; rejectedQuantity: string; accepted: string; unitCost: string; batchNumber: string | null; expiresAt: string | null }>;
}

export interface ProductionProduct {
  id: string;
  name: string;
  catalogType: string;
  variants: Array<{ id: string; name: string; price: string; trackStock: boolean; recipeId: string | null }>;
}

export interface Recipe {
  id: string;
  product: { id: string; name: string };
  variant: { id: string; name: string; price: string } | null;
  name: string;
  version: number;
  isActive: boolean;
  yieldQuantity: string;
  yieldUnit: MeasureUnit;
  instructions: string | null;
  approvedAt: string | null;
  ingredients: Array<{ inventoryItemId: string; name: string; unitLabel: string; quantity: string; wastagePercent: number; notes: string | null; unitCost: string | null; lineCost: string | null }>;
  cost: { batch: string; perUnit: string; complete: boolean; marginPercent: number | null };
  updatedAt: string;
}
export interface RecipeDetail extends Recipe {
  history: Array<{ id: string; version: number; isActive: boolean; createdAt: string }>;
}

export type ProductionStatus = "PLANNED" | "IN_PROGRESS" | "COMPLETED" | "QUALITY_CHECKED" | "READY_FOR_SALE" | "CANCELLED";
export interface ProductionOrder {
  id: string;
  productionNumber: string;
  scheduledDate: string;
  priority: "LOW" | "NORMAL" | "HIGH" | "URGENT";
  status: ProductionStatus;
  notes: string | null;
  assignedTo: string | null;
  startedAt: string | null;
  completedAt: string | null;
  qualityCheckedAt: string | null;
  items: Array<{
    id: string;
    product: { id: string; name: string };
    variant: { id: string; name: string; trackStock: boolean };
    recipe: { id: string; name: string; version: number; yieldQuantity: string } | null;
    plannedQuantity: string;
    producedQuantity: string;
    rejectedQuantity: string;
    notes: string | null;
    forOrder: { id: string; orderNumber: string; scheduledFor: string | null } | null;
    batches: Array<{ id: string; batchNumber: string; quantity: string; unitCost: string | null; expiresAt: string | null; qualityPassed: boolean | null }>;
    unitCost: string | null;
    usage: Array<{ inventoryItemId: string; name: string; unitLabel: string; standard: string; actual: string; variance: string }>;
  }>;
  requirements: Array<{ inventoryItemId: string; name: string; unitLabel: string; needed: string; available: string; short: string | null }>;
  createdAt: string;
}

export interface ProductionPlan {
  date: string;
  customerOrders: Array<{
    orderItemId: string;
    order: { id: string; orderNumber: string; scheduledFor: string | null; fulfillmentType: string };
    variantId: string;
    name: string;
    quantity: number;
    cake: { flavour: string | null; weightKg: string; eggless: boolean; message: string | null } | null;
    notes: string | null;
  }>;
  restock: Array<{ variantId: string; name: string; available: string; reorderLevel: string; suggested: string; low: boolean }>;
}

export type KitchenStation = "FOOD_KITCHEN" | "BAKERY" | "BEVERAGE";
export type KitchenTicketStatus = "QUEUED" | "IN_PROGRESS" | "READY" | "SERVED" | "CANCELLED";
export interface KitchenTicket {
  id: string;
  ticketNumber: string;
  station: KitchenStation;
  status: KitchenTicketStatus;
  priority: "LOW" | "NORMAL" | "HIGH" | "URGENT";
  source: { type: "ONLINE" | "COUNTER"; id: string; number: string | null; fulfillmentType: string | null; customer: string | null; notes: string | null };
  dueAt: string | null;
  createdAt: string;
  startedAt: string | null;
  readyAt: string | null;
  waitingMinutes: number;
  late: boolean;
  items: Array<{ id: string; name: string; quantity: number; notes: string | null; done: boolean }>;
}

export function createOperationsApi(http: HttpClient) {
  const unwrap = <T>(p: Promise<Data<T>>) => p.then((r) => r.data);
  const get = <T>(path: string, query?: Query) => unwrap(http.request<Data<T>>(path, { query }));
  const post = <T>(path: string, body: unknown = {}) => unwrap(http.request<Data<T>>(path, { method: "POST", body }));
  const patch = <T>(path: string, body: unknown) => unwrap(http.request<Data<T>>(path, { method: "PATCH", body }));

  return {
    inventory: {
      items: (query: { kind?: InventoryKind; low?: "true"; q?: string; active?: "true" | "false" | "all"; page?: number; pageSize?: number } = {}) =>
        http.request<{ data: StockItem[]; meta: PageMeta & { lowCount: number; nearExpiryCount: number; stockValue: string } }>("/inventory/items", { query }),
      item: (id: string) => get<StockItemDetail>(`/inventory/items/${id}`),
      createItem: (body: In<typeof inventoryItemSchema>) => post<StockItemDetail>("/inventory/items", body),
      updateItem: (id: string, body: In<typeof updateInventoryItemSchema>) => patch<StockItemDetail>(`/inventory/items/${id}`, body),
      movements: (query: { itemId?: string; type?: string; from?: string; to?: string; page?: number; pageSize?: number } = {}) =>
        http.request<{ data: StockMovement[]; meta: PageMeta }>("/inventory/movements", { query }),
      adjust: (body: In<typeof stockAdjustmentSchema>) => post<StockItemDetail>("/inventory/adjustments", body),
      count: (body: In<typeof stockCountSchema>) => post<{ difference: string; item: StockItemDetail }>("/inventory/counts", body),
      wastage: (body: In<typeof wastageSchema>) => post<StockItemDetail>("/inventory/wastage", body),
      expiring: (withinHours = 48) => get<ExpiringBatch[]>("/inventory/expiring", { withinHours }),
      writeOff: (batchId: string, notes?: string) => post<ExpiringBatch[]>(`/inventory/batches/${batchId}/write-off`, { notes }),
      branches: () => get<Array<{ id: string; name: string; code: string; current: boolean }>>("/inventory/branches"),
      transfers: {
        list: () => get<StockTransfer[]>("/inventory/transfers"),
        create: (body: In<typeof transferSchema>) => post<StockTransfer>("/inventory/transfers", body),
        dispatch: (id: string) => post<StockTransfer>(`/inventory/transfers/${id}/dispatch`),
        /** Booked at the receiving branch, so the request is made as that branch. */
        receive: (id: string, toBranchId: string, body: In<typeof receiveTransferSchema>) =>
          unwrap(http.request<Data<StockTransfer>>(`/inventory/transfers/${id}/receive`, { method: "POST", body, headers: { "X-Branch-Id": toBranchId } })),
        cancel: (id: string) => post<StockTransfer>(`/inventory/transfers/${id}/cancel`),
      },
    },
    purchases: {
      suppliers: {
        list: (query: { q?: string; active?: string } = {}) => get<Supplier[]>("/purchases/suppliers", query),
        get: (id: string) => get<SupplierDetail>(`/purchases/suppliers/${id}`),
        create: (body: In<typeof supplierSchema>) => post<Supplier>("/purchases/suppliers", body),
        update: (id: string, body: In<typeof updateSupplierSchema>) => patch<Supplier>(`/purchases/suppliers/${id}`, body),
      },
      orders: {
        list: (query: { status?: string; supplierId?: string; q?: string; page?: number; pageSize?: number } = {}) => http.request<{ data: PurchaseOrder[]; meta: PageMeta }>("/purchases/orders", { query }),
        get: (id: string) => get<PurchaseOrder>(`/purchases/orders/${id}`),
        create: (body: In<typeof purchaseOrderSchema>) => post<PurchaseOrder>("/purchases/orders", body),
        update: (id: string, body: In<typeof updatePurchaseOrderSchema>) => patch<PurchaseOrder>(`/purchases/orders/${id}`, body),
        send: (id: string) => post<PurchaseOrder>(`/purchases/orders/${id}/send`),
        cancel: (id: string) => post<PurchaseOrder>(`/purchases/orders/${id}/cancel`),
      },
      receipts: {
        list: (query: { supplierId?: string; q?: string; page?: number; pageSize?: number } = {}) => http.request<{ data: GoodsReceipt[]; meta: PageMeta }>("/purchases/receipts", { query }),
        create: (body: In<typeof goodsReceiptSchema>) => post<GoodsReceipt>("/purchases/receipts", body),
      },
      invoices: {
        list: (query: { status?: string; supplierId?: string; q?: string; page?: number; pageSize?: number } = {}) =>
          http.request<{ data: PurchaseInvoice[]; meta: PageMeta & { outstanding: string } }>("/purchases/invoices", { query }),
        create: (body: In<typeof purchaseInvoiceSchema>) => post<PurchaseInvoice>("/purchases/invoices", body),
      },
      payments: {
        list: (query: { supplierId?: string } = {}) => get<SupplierPayment[]>("/purchases/payments", query),
        create: (body: In<typeof supplierPaymentSchema>) => post<SupplierPayment>("/purchases/payments", body),
      },
    },
    production: {
      products: (q?: string) => get<ProductionProduct[]>("/production/products", { q }),
      recipes: {
        list: (query: { productId?: string; all?: "true" } = {}) => get<Recipe[]>("/production/recipes", query),
        get: (id: string) => get<RecipeDetail>(`/production/recipes/${id}`),
        save: (body: In<typeof recipeSchema>) => post<RecipeDetail>("/production/recipes", body),
      },
      orders: {
        list: (query: { date?: string; status?: string; q?: string; page?: number; pageSize?: number } = {}) => http.request<{ data: ProductionOrder[]; meta: PageMeta }>("/production/orders", { query }),
        get: (id: string) => get<ProductionOrder>(`/production/orders/${id}`),
        create: (body: In<typeof productionOrderSchema>) => post<ProductionOrder>("/production/orders", body),
        start: (id: string) => post<ProductionOrder>(`/production/orders/${id}/start`),
        complete: (id: string, body: In<typeof completeProductionSchema>) => post<ProductionOrder>(`/production/orders/${id}/complete`, body),
        qualityCheck: (id: string, body: { passed: boolean; notes?: string }) => post<ProductionOrder>(`/production/orders/${id}/quality-check`, body),
        cancel: (id: string) => post<ProductionOrder>(`/production/orders/${id}/cancel`),
      },
      plan: (date?: string) => get<ProductionPlan>("/production/plan", { date }),
    },
    kds: {
      tickets: (query: { station?: KitchenStation; view?: "active" | "done" } = {}) =>
        http.request<{ data: KitchenTicket[]; meta: { scheduledLater: number; serverTime: string } }>("/kds/tickets", { query }),
      bump: (id: string, action: "start" | "ready" | "served" | "recall") => post<KitchenTicket>(`/kds/tickets/${id}/${action}`),
      toggleItem: (itemId: string) => post<{ id: string; done: boolean }>(`/kds/items/${itemId}/toggle`),
    },
  };
}
