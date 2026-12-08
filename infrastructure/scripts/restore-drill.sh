#!/usr/bin/env bash
# Restore drill: restore a backup into a throwaway database and prove the data is whole.
#   SOURCE_URL=postgresql://.../food_bakery_erp  SCRATCH_URL=postgresql://.../erp_restore_drill  ./restore-drill.sh backup.dump
# SCRATCH_URL's database is DROPPED and recreated, so its name must contain "restore".
# Checks: every table's row count matches the source (when SOURCE_URL is reachable), stock levels
# equal the sum of stock movements, document numbers have no repeats, and order totals add up.
set -euo pipefail
DUMP=${1:?Give the .dump file}
: "${SCRATCH_URL:?Set SCRATCH_URL}"
SCRATCH=${SCRATCH_URL%%\?*}
DB=${SCRATCH##*/}
ADMIN=${SCRATCH%/*}/postgres
[[ "$DB" == *restore* ]] || { echo "Refusing: the scratch database name must contain 'restore' (got $DB)"; exit 1; }
if [ -f "$DUMP.sha256" ]; then sha256sum -c "$DUMP.sha256"; fi

started=$(date +%s)
psql -q "$ADMIN" -c "DROP DATABASE IF EXISTS \"$DB\"" -c "CREATE DATABASE \"$DB\""
pg_restore --no-owner --no-privileges --exit-on-error --jobs=4 --dbname="$SCRATCH" "$DUMP"
echo "Restored in $(( $(date +%s) - started )) s"

q() { psql -X -A -t -q "$1" -c "$2"; }
fail=0
counts="SELECT string_agg(format('%s=%s', relname, n_live_tup), ' ' ORDER BY relname) FROM (SELECT relname, (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM %I', relname), false, true, '')))[1]::text::bigint AS n_live_tup FROM pg_stat_user_tables WHERE schemaname = 'public') t"
if [ -n "${SOURCE_URL:-}" ]; then
  src=$(q "${SOURCE_URL%%\?*}" "$counts"); dst=$(q "$SCRATCH" "$counts")
  if [ "$src" = "$dst" ]; then echo "OK   row counts match the source in every table"; else echo "WARN row counts differ (expected if the source changed after the backup)"; diff <(tr ' ' '\n' <<<"$src") <(tr ' ' '\n' <<<"$dst") | head -20 || true; fi
fi

check() { # name, SQL returning the number of problems
  local n; n=$(q "$SCRATCH" "$2")
  if [ "$n" = "0" ]; then echo "OK   $1"; else echo "FAIL $1: $n problem rows"; fail=1; fi
}
check "stock levels equal the sum of stock movements" "
  SELECT count(*) FROM stock_levels sl
  LEFT JOIN (SELECT branch_id, inventory_item_id, sum(quantity) q FROM stock_movements GROUP BY 1, 2) m
    ON m.branch_id = sl.branch_id AND m.inventory_item_id = sl.inventory_item_id
  WHERE sl.quantity_on_hand <> coalesce(m.q, 0)"
check "no repeated bill numbers" "SELECT count(*) FROM (SELECT branch_id, bill_number FROM pos_sales WHERE bill_number IS NOT NULL GROUP BY 1, 2 HAVING count(*) > 1) d"
check "no repeated order numbers" "SELECT count(*) FROM (SELECT order_number FROM orders GROUP BY 1 HAVING count(*) > 1) d"
check "every bill's payments cover its total" "
  SELECT count(*) FROM pos_sales s WHERE s.status = 'COMPLETED'
    AND (SELECT coalesce(sum(p.amount), 0) FROM pos_payments p WHERE p.pos_sale_id = s.id) < s.grand_total"
check "foreign keys are valid (no orphan order items)" "SELECT count(*) FROM order_items i LEFT JOIN orders o ON o.id = i.order_id WHERE o.id IS NULL"
echo "Latest order: $(q "$SCRATCH" "SELECT coalesce(max(placed_at)::text, 'none') FROM orders")   latest bill: $(q "$SCRATCH" "SELECT coalesce(max(completed_at)::text, 'none') FROM pos_sales")"
if [ "$fail" = 0 ]; then echo "Restore drill passed"; else echo "Restore drill FAILED"; exit 1; fi
