-- Document numbers carry the branch code, which can be up to 16 characters.
ALTER TABLE "orders" ALTER COLUMN "order_number" TYPE VARCHAR(40);
ALTER TABLE "refunds" ALTER COLUMN "credit_note_number" TYPE VARCHAR(40);
ALTER TABLE "invoices" ALTER COLUMN "invoice_number" TYPE VARCHAR(40);
ALTER TABLE "stock_transfers" ALTER COLUMN "transfer_number" TYPE VARCHAR(40);
ALTER TABLE "purchase_orders" ALTER COLUMN "po_number" TYPE VARCHAR(40);
ALTER TABLE "goods_receipts" ALTER COLUMN "grn_number" TYPE VARCHAR(40);
ALTER TABLE "production_orders" ALTER COLUMN "production_number" TYPE VARCHAR(40);
ALTER TABLE "pos_sales" ALTER COLUMN "bill_number" TYPE VARCHAR(40);
