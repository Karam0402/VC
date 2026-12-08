import { z } from "zod";
import { gstin, indianMobile, moneyString, pagination, quantityString, patchOf } from "./common";

const isoDate = z.iso.date();
const positiveQty = quantityString.refine((v) => Number(v) > 0, "Must be more than 0");
const unitCost = z
  .string()
  .trim()
  .regex(/^\d{1,8}(\.\d{1,4})?$/, "Enter a valid cost");
const optionalText = (max: number) => z.string().trim().max(max).optional();

export const measureUnits = ["PIECE", "GRAM", "KILOGRAM", "MILLILITRE", "LITRE", "PACKET", "BOX", "DOZEN"] as const;
export const wastageReasons = ["BURNT", "DAMAGED", "EXPIRED", "QUALITY_REJECTED", "SPILLAGE", "OVER_PRODUCTION", "OTHER"] as const;

// ------------------------------------------------------------------ items

/** Raw materials and packaging. Finished goods are created from products marked "track stock". */
export const inventoryItemSchema = z.object({
  kind: z.enum(["RAW_MATERIAL", "PACKAGING"]),
  name: z.string().trim().min(2).max(120),
  sku: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{2,40}$/, "Letters, numbers and dashes only"),
  unit: z.enum(measureUnits),
  reorderLevel: quantityString.default("0"),
  reorderQuantity: quantityString.nullable().optional(),
  isPerishable: z.boolean().default(false),
  shelfLifeHours: z.number().int().min(1).max(24 * 365 * 3).nullable().optional(),
  nearExpiryHours: z.number().int().min(1).max(24 * 90).default(24),
  // Ingredient details (raw materials only)
  category: optionalText(60),
  defaultSupplierId: z.uuid().nullable().optional(),
  isAllergen: z.boolean().default(false),
  containsEgg: z.boolean().default(false),
  storageNotes: optionalText(300),
});
export const updateInventoryItemSchema = patchOf(inventoryItemSchema.omit({ kind: true })).extend({ isActive: z.boolean().optional() });

export const inventoryQuerySchema = pagination.extend({
  kind: z.enum(["FINISHED_PRODUCT", "RAW_MATERIAL", "PACKAGING"]).optional(),
  low: z.enum(["true", "false"]).optional(),
  active: z.enum(["true", "false", "all"]).default("true"),
});

export const movementQuerySchema = pagination.extend({
  itemId: z.uuid().optional(),
  type: z.string().max(40).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
});

// ------------------------------------------------------------ adjustments

const batchIn = z.object({
  batchNumber: z.string().trim().max(32).optional(),
  manufacturedAt: isoDate.optional(),
  expiresAt: isoDate.optional(),
});

/** Count correction or opening stock. `IN` can start a batch (with expiry) for perishables. */
export const stockAdjustmentSchema = z.object({
  inventoryItemId: z.uuid(),
  direction: z.enum(["IN", "OUT"]),
  quantity: positiveQty,
  reason: z.string().trim().min(3).max(200),
  opening: z.boolean().default(false),
  unitCost: unitCost.optional(),
  batch: batchIn.optional(),
});

/** Physical count: the system works out the difference and posts it. */
export const stockCountSchema = z.object({
  inventoryItemId: z.uuid(),
  countedQuantity: quantityString,
  reason: z.string().trim().min(3).max(200),
});

export const wastageSchema = z.object({
  inventoryItemId: z.uuid(),
  quantity: positiveQty,
  reason: z.enum(wastageReasons),
  notes: optionalText(300),
  batchId: z.uuid().optional(),
});

export const transferSchema = z.object({
  toBranchId: z.uuid(),
  notes: optionalText(300),
  items: z.array(z.object({ inventoryItemId: z.uuid(), quantity: positiveQty })).min(1).max(100),
});
export const receiveTransferSchema = z.object({
  items: z.array(z.object({ inventoryItemId: z.uuid(), receivedQuantity: quantityString })).min(1).max(100),
});

// ------------------------------------------------------------- suppliers

export const supplierSchema = z.object({
  name: z.string().trim().min(2).max(120),
  contactPerson: optionalText(80),
  phone: indianMobile.optional(),
  email: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address")).optional(),
  gstin: gstin.optional(),
  address: optionalText(300),
  paymentTermsDays: z.number().int().min(0).max(180).default(0),
  openingBalance: moneyString.default("0"),
  notes: optionalText(500),
});
export const updateSupplierSchema = patchOf(supplierSchema).extend({ isActive: z.boolean().optional() });

// -------------------------------------------------------- purchase orders

const poLine = z.object({
  inventoryItemId: z.uuid(),
  quantity: positiveQty,
  unitPrice: unitCost,
  taxRate: z.number().min(0).max(28).default(0),
});

export const purchaseOrderSchema = z.object({
  supplierId: z.uuid(),
  expectedDate: isoDate.optional(),
  notes: optionalText(500),
  items: z.array(poLine).min(1).max(100),
});
export const updatePurchaseOrderSchema = patchOf(purchaseOrderSchema.omit({ supplierId: true }));

export const purchaseQuerySchema = pagination.extend({
  status: z.string().max(30).optional(),
  supplierId: z.uuid().optional(),
});

// --------------------------------------------------------- goods received

export const goodsReceiptSchema = z.object({
  supplierId: z.uuid(),
  purchaseOrderId: z.uuid().optional(),
  notes: optionalText(500),
  items: z
    .array(
      z.object({
        inventoryItemId: z.uuid(),
        quantity: quantityString,
        rejectedQuantity: quantityString.default("0"),
        unitCost,
        batchNumber: z.string().trim().max(32).optional(),
        manufacturedAt: isoDate.optional(),
        expiresAt: isoDate.optional(),
      }),
    )
    .min(1)
    .max(100),
});

// -------------------------------------------------- invoices and payments

export const purchaseInvoiceSchema = z
  .object({
    supplierId: z.uuid(),
    goodsReceiptId: z.uuid().optional(),
    invoiceNumber: z.string().trim().min(1).max(40),
    invoiceDate: isoDate,
    dueDate: isoDate.optional(),
    taxableAmount: moneyString,
    taxAmount: moneyString.default("0"),
    documentUrl: z.url().max(500).optional(),
  })
  .refine((v) => !v.dueDate || v.dueDate >= v.invoiceDate, { path: ["dueDate"], message: "Due date can't be before the invoice date" });

export const supplierPaymentSchema = z.object({
  supplierId: z.uuid(),
  amount: moneyString.refine((v) => Number(v) > 0, "Must be more than 0"),
  /** NET_BANKING covers NEFT/RTGS/IMPS bank transfers; use OTHER with the cheque number as reference. */
  method: z.enum(["CASH", "UPI", "NET_BANKING", "CARD", "OTHER"]),
  reference: optionalText(60),
  paidAt: isoDate,
  notes: optionalText(300),
  /** Which bills this pays. Left empty, it settles the oldest unpaid bills first. */
  allocations: z.array(z.object({ invoiceId: z.uuid(), amount: moneyString })).max(50).optional(),
});
