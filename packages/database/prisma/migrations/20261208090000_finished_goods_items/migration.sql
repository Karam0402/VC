-- Finished-goods stock items for every product size already marked "track stock".
-- New ones are created by the API (StockService.syncFinishedItems) when tracking is switched on.
INSERT INTO inventory_items (id, kind, name, sku, unit, product_variant_id, is_perishable, created_at, updated_at)
SELECT gen_random_uuid(), 'FINISHED_PRODUCT', p.name || ' (' || v.name || ')', v.sku, 'PIECE', v.id, true, now(), now()
FROM product_variants v
JOIN products p ON p.id = v.product_id
LEFT JOIN inventory_items i ON i.product_variant_id = v.id
WHERE v.track_stock AND v.deleted_at IS NULL AND i.id IS NULL
ON CONFLICT DO NOTHING;
