-- A year of trading for one busy shop, to check query plans and report speed.
-- Run only against the throwaway perf database (see perf/README.md). Never against real data.
\set ON_ERROR_STOP on
SET synchronous_commit = off;

DO $$ BEGIN
  IF current_database() NOT LIKE '%perf%' THEN RAISE EXCEPTION 'Refusing to load test volume into %', current_database(); END IF;
END $$;

-- Catalogue: 40 sizes, every other one stock-tracked.
INSERT INTO categories (id, catalog_type, name, slug, updated_at)
VALUES ('00000000-0000-7000-8000-000000000001', 'BAKERY', 'Perf bakery', 'perf-bakery', now()),
       ('00000000-0000-7000-8000-000000000002', 'FOOD', 'Perf food', 'perf-food', now());
INSERT INTO products (id, category_id, catalog_type, name, slug, hsn_code, updated_at)
SELECT ('00000000-0000-7000-8001-' || lpad(g::text, 12, '0'))::uuid,
       CASE WHEN g % 2 = 0 THEN '00000000-0000-7000-8000-000000000001'::uuid ELSE '00000000-0000-7000-8000-000000000002'::uuid END,
       CASE WHEN g % 2 = 0 THEN 'BAKERY' ELSE 'FOOD' END::"CatalogType", 'Perf product ' || g, 'perf-product-' || g,
       CASE WHEN g % 2 = 0 THEN '1905' ELSE '2106' END, now()
FROM generate_series(1, 40) g;
INSERT INTO product_variants (id, product_id, name, sku, mrp, selling_price, cost_price, track_stock, updated_at)
SELECT ('00000000-0000-7000-8002-' || lpad(g::text, 12, '0'))::uuid, ('00000000-0000-7000-8001-' || lpad(g::text, 12, '0'))::uuid,
       'Regular', 'PERF-' || g, 50 + g * 5, 50 + g * 5, 20 + g * 2, g % 2 = 0, now()
FROM generate_series(1, 40) g;
INSERT INTO inventory_items (id, kind, name, sku, unit, product_variant_id, average_cost, reorder_level, updated_at)
SELECT ('00000000-0000-7000-8003-' || lpad(g::text, 12, '0'))::uuid, 'FINISHED_PRODUCT', 'Perf product ' || g, 'PERF-FG-' || g, 'PIECE',
       ('00000000-0000-7000-8002-' || lpad(g::text, 12, '0'))::uuid, 20 + g * 2, 10, now()
FROM generate_series(2, 40, 2) g;

-- 50,000 customers who signed up over the year.
INSERT INTO users (id, type, full_name, phone, created_at, updated_at, date_of_birth)
SELECT ('00000000-0000-7000-8004-' || lpad(g::text, 12, '0'))::uuid, 'CUSTOMER', 'Perf customer ' || g, '+9170' || lpad(g::text, 8, '0'),
       now() - (g % 365) * interval '1 day', now(), date '1990-01-01' + (g % 365)
FROM generate_series(1, 50000) g;

-- One cashier and till.
INSERT INTO users (id, type, full_name, email, updated_at) VALUES ('00000000-0000-7000-8005-000000000001', 'STAFF', 'Perf cashier', 'perf.cashier@perf.local', now());
INSERT INTO staff_profiles (id, user_id, branch_id, employee_code, designation, updated_at)
SELECT '00000000-0000-7000-8005-000000000002', '00000000-0000-7000-8005-000000000001', id, 'PERF0001', 'Cashier', now() FROM branches WHERE code = 'MAIN';
INSERT INTO pos_terminals (id, branch_id, name, code, updated_at) SELECT '00000000-0000-7000-8005-000000000003', id, 'Perf till', 'PERFTILL', now() FROM branches WHERE code = 'MAIN';
INSERT INTO pos_sessions (id, branch_id, terminal_id, opened_by_id, opening_cash, status)
SELECT '00000000-0000-7000-8005-000000000004', id, '00000000-0000-7000-8005-000000000003', '00000000-0000-7000-8005-000000000002', 0, 'CLOSED' FROM branches WHERE code = 'MAIN';

-- 120,000 online orders over 365 days, 2 lines each; 4% cancelled.
INSERT INTO orders (id, order_number, branch_id, customer_id, channel, fulfillment_type, status, payment_status, payment_provider,
                    subtotal, taxable_amount, cgst_total, sgst_total, tax_total, grand_total, amount_paid, placed_at, created_at, updated_at, idempotency_key)
SELECT ('00000000-0000-7000-8006-' || lpad(g::text, 12, '0'))::uuid, 'ORD/PERF/' || g, b.id,
       ('00000000-0000-7000-8004-' || lpad((1 + g % 50000)::text, 12, '0'))::uuid,
       (ARRAY['WEB','ANDROID','IOS'])[1 + g % 3]::"OrderChannel", (ARRAY['DELIVERY','PICKUP'])[1 + g % 2]::"FulfillmentType",
       CASE WHEN g % 25 = 0 THEN 'CANCELLED' ELSE 'DELIVERED' END::"OrderStatus", 'PAID', 'RAZORPAY',
       420, 400, 10, 10, 20, 420, 420, ts, ts, ts, 'perf:' || g
FROM generate_series(1, 120000) g, branches b, LATERAL (SELECT now() - (g % 365) * interval '1 day' - (g % 600) * interval '1 minute' AS ts) t
WHERE b.code = 'MAIN';
INSERT INTO order_items (id, order_id, product_variant_id, product_name, variant_name, sku, hsn_code, catalog_type, kitchen_station, quantity, unit_price,
                         line_subtotal, tax_rate, taxable_amount, cgst_amount, sgst_amount, line_total)
SELECT gen_random_uuid(), ('00000000-0000-7000-8006-' || lpad(g::text, 12, '0'))::uuid, ('00000000-0000-7000-8002-' || lpad(v::text, 12, '0'))::uuid,
       'Perf product ' || v, 'Regular', 'PERF-' || v, CASE WHEN v % 2 = 0 THEN '1905' ELSE '2106' END,
       CASE WHEN v % 2 = 0 THEN 'BAKERY' ELSE 'FOOD' END::"CatalogType", 'BAKERY', 2, 105, 210, 5, 200, 5, 5, 210
FROM generate_series(1, 120000) g, LATERAL (VALUES (1 + g % 40), (1 + (g * 7) % 40)) AS x(v);

-- 120,000 counter bills over 365 days, 2 lines each.
INSERT INTO pos_sales (id, bill_number, branch_id, session_id, cashier_id, customer_id, status, subtotal, taxable_amount, cgst_total, sgst_total, tax_total, grand_total,
                       completed_at, created_at, updated_at, idempotency_key)
SELECT ('00000000-0000-7000-8007-' || lpad(g::text, 12, '0'))::uuid, 'BILL/PERF/' || g, b.id, '00000000-0000-7000-8005-000000000004', '00000000-0000-7000-8005-000000000002',
       CASE WHEN g % 4 = 0 THEN ('00000000-0000-7000-8004-' || lpad((1 + g % 50000)::text, 12, '0'))::uuid END,
       'COMPLETED', 315, 300, 7.5, 7.5, 15, 315, ts, ts, ts, 'perf-pos:' || g
FROM generate_series(1, 120000) g, branches b, LATERAL (SELECT now() - (g % 365) * interval '1 day' - (g % 700) * interval '1 minute' AS ts) t
WHERE b.code = 'MAIN';
INSERT INTO pos_sale_items (id, pos_sale_id, product_variant_id, product_name, variant_name, sku, hsn_code, catalog_type, kitchen_station, quantity, unit_price,
                            line_subtotal, tax_rate, taxable_amount, cgst_amount, sgst_amount, line_total)
SELECT gen_random_uuid(), ('00000000-0000-7000-8007-' || lpad(g::text, 12, '0'))::uuid, ('00000000-0000-7000-8002-' || lpad(v::text, 12, '0'))::uuid,
       'Perf product ' || v, 'Regular', 'PERF-' || v, CASE WHEN v % 2 = 0 THEN '1905' ELSE '2106' END,
       CASE WHEN v % 2 = 0 THEN 'BAKERY' ELSE 'FOOD' END::"CatalogType", 'BAKERY', 1, 157.5, 157.5, 5, 150, 3.75, 3.75, 157.5
FROM generate_series(1, 120000) g, LATERAL (VALUES (1 + g % 40), (1 + (g * 3) % 40)) AS x(v);
INSERT INTO pos_payments (id, pos_sale_id, method, amount, created_at)
SELECT gen_random_uuid(), ('00000000-0000-7000-8007-' || lpad(g::text, 12, '0'))::uuid, (ARRAY['CASH','UPI','CARD'])[1 + g % 3]::"PaymentMethod", 315, now() - (g % 365) * interval '1 day'
FROM generate_series(1, 120000) g;

-- Stock: a sale movement per tracked line, plus receipts.
INSERT INTO stock_movements (id, branch_id, inventory_item_id, type, quantity, balance_after, unit_cost, reference_type, reference_id, idempotency_key, created_at)
SELECT gen_random_uuid(), s.branch_id, ii.id, 'SALE_POS', -li.quantity, 0, ii.average_cost, 'POS_SALE', s.id, 'perf-mv:' || li.id, s.completed_at
FROM pos_sale_items li JOIN pos_sales s ON s.id = li.pos_sale_id JOIN inventory_items ii ON ii.product_variant_id = li.product_variant_id
WHERE s.idempotency_key LIKE 'perf-pos:%';
-- Matching opening stock a year ago, so stock levels (none yet) still equal the sum of movements.
INSERT INTO stock_movements (id, branch_id, inventory_item_id, type, quantity, balance_after, unit_cost, reference_type, reference_id, idempotency_key, created_at)
SELECT gen_random_uuid(), m.branch_id, m.inventory_item_id, 'ADJUSTMENT_IN', -sum(m.quantity), 0, max(m.unit_cost), 'ADJUSTMENT', NULL, 'perf-open:' || m.inventory_item_id, now() - interval '366 days'
FROM stock_movements m WHERE m.idempotency_key LIKE 'perf-mv:%' GROUP BY m.branch_id, m.inventory_item_id;

-- Inbox: 3 order updates per online order.
INSERT INTO notifications (id, user_id, channel, type, title, body, data, status, created_at, read_at)
SELECT gen_random_uuid(), o.customer_id, 'IN_APP', 'ORDER_STATUS', 'Order update', 'Your order moved on', jsonb_build_object('orderId', o.id), 'SENT', o.placed_at + k * interval '10 minutes',
       CASE WHEN k < 3 THEN o.placed_at + interval '1 hour' END
FROM orders o, generate_series(1, 3) k WHERE o.idempotency_key LIKE 'perf:%';

ANALYZE categories, products, product_variants, inventory_items, users, staff_profiles, orders, order_items, pos_sales, pos_sale_items, pos_payments, stock_movements, notifications;
SELECT 'orders' AS t, count(*) FROM orders UNION ALL SELECT 'order_items', count(*) FROM order_items UNION ALL SELECT 'pos_sales', count(*) FROM pos_sales
UNION ALL SELECT 'pos_sale_items', count(*) FROM pos_sale_items UNION ALL SELECT 'stock_movements', count(*) FROM stock_movements UNION ALL SELECT 'notifications', count(*) FROM notifications UNION ALL SELECT 'users', count(*) FROM users;
