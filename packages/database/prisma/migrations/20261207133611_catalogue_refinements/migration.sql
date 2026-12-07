-- Phase 3: catalogue refinements
-- Trigram matching for typo-tolerant product search (trusted extension, no superuser needed)
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- AlterTable
ALTER TABLE "product_availability" ADD COLUMN     "daily_limit" INTEGER;

-- AlterTable
ALTER TABLE "products" ADD COLUMN     "meta_description" VARCHAR(160),
ADD COLUMN     "meta_title" VARCHAR(70);

-- CreateIndex
CREATE INDEX "products_name_trgm_idx" ON "products" USING GIN ("name" gin_trgm_ops);

-- Postgres treats NULLs as distinct, so the (product, branch, day) unique key does not stop two
-- "every day" (day_of_week IS NULL) rows for the same product and branch. This index does.
CREATE UNIQUE INDEX "product_availability_one_everyday_row" ON "product_availability" ("product_id", "branch_id") WHERE "day_of_week" IS NULL;

ALTER TABLE "product_availability" ADD CONSTRAINT "product_availability_daily_limit_positive" CHECK ("daily_limit" IS NULL OR "daily_limit" > 0);
ALTER TABLE "product_addons" ADD CONSTRAINT "product_addons_price_valid" CHECK ("price" >= 0 AND "max_quantity" >= 1);
ALTER TABLE "products" ADD CONSTRAINT "products_prep_time_valid" CHECK ("prep_time_minutes" >= 0 AND "advance_order_hours" >= 0 AND ("max_qty_per_order" IS NULL OR "max_qty_per_order" > 0));
ALTER TABLE "categories" ADD CONSTRAINT "categories_not_own_parent" CHECK ("parent_id" IS NULL OR "parent_id" <> "id");
ALTER TABLE "cake_options" ADD CONSTRAINT "cake_options_price_valid" CHECK ("price_adjustment" >= 0 AND ("price_per_kg" IS NULL OR "price_per_kg" >= 0));
