import { z } from "zod";
import { pagination, quantityString } from "./common";
import { measureUnits } from "./inventory";

const isoDate = z.iso.date();
const positiveQty = quantityString.refine((v) => Number(v) > 0, "Must be more than 0");

/** Saving a recipe for a product (or one of its sizes) creates a new version; older versions stay for history. */
export const recipeSchema = z.object({
  productId: z.uuid(),
  productVariantId: z.uuid().nullable().optional(),
  name: z.string().trim().min(2).max(120),
  yieldQuantity: positiveQty,
  yieldUnit: z.enum(measureUnits).default("PIECE"),
  instructions: z.string().trim().max(5000).optional(),
  ingredients: z
    .array(
      z.object({
        inventoryItemId: z.uuid(),
        quantity: positiveQty,
        wastagePercent: z.number().min(0).max(50).default(0),
        notes: z.string().trim().max(200).optional(),
      }),
    )
    .min(1, "Add at least one ingredient")
    .max(60),
});

export const productionOrderSchema = z.object({
  scheduledDate: isoDate,
  priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).default("NORMAL"),
  notes: z.string().trim().max(500).optional(),
  items: z
    .array(
      z.object({
        variantId: z.uuid(),
        plannedQuantity: positiveQty,
        /** A customer's order line this is being made for (custom cakes). */
        orderItemId: z.uuid().optional(),
        notes: z.string().trim().max(300).optional(),
      }),
    )
    .min(1)
    .max(50),
});

export const completeProductionSchema = z.object({
  items: z
    .array(
      z.object({
        itemId: z.uuid(),
        producedQuantity: quantityString,
        rejectedQuantity: quantityString.default("0"),
        /** What was really used. Left out, the recipe amount for what was made (plus its expected loss) is used. */
        usage: z.array(z.object({ inventoryItemId: z.uuid(), actualQuantity: quantityString })).max(60).optional(),
      }),
    )
    .min(1)
    .max(50),
  notes: z.string().trim().max(500).optional(),
});

export const qualityCheckSchema = z.object({
  passed: z.boolean(),
  notes: z.string().trim().max(500).optional(),
});

export const productionQuerySchema = pagination.extend({
  date: isoDate.optional(),
  status: z.string().max(30).optional(),
});
