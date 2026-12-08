-- Phase 10: indexes found with EXPLAIN ANALYZE on a year of data (see docs/PHASE-10-REPORT.md).
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Reports, dashboards and alerts filter sales by when they happened.
CREATE INDEX "orders_placed_at_idx" ON "orders"("placed_at");
CREATE INDEX "pos_sales_completed_at_idx" ON "pos_sales"("completed_at");
CREATE INDEX "pos_sales_cashier_id_completed_at_idx" ON "pos_sales"("cashier_id", "completed_at");

-- Admin order search by order number, customer phone or customer name ("contains").
CREATE INDEX "orders_order_number_trgm_idx" ON "orders" USING GIN ("order_number" gin_trgm_ops);
CREATE INDEX "users_phone_trgm_idx" ON "users" USING GIN ("phone" gin_trgm_ops);
CREATE INDEX "users_full_name_trgm_idx" ON "users" USING GIN ("full_name" gin_trgm_ops);
