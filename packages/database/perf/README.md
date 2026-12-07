# Performance data

`volume.sql` loads a year of trading for one busy shop (50,000 customers, 120,000 online orders, 120,000 counter bills, stock movements and notifications) so query plans and report speed can be checked at a realistic size. It refuses to run unless the database name contains `perf`.

```bash
export PERF_DB=postgresql://erp:erp_dev_password@localhost:5432/food_bakery_erp_perf
createdb -h localhost -U erp food_bakery_erp_perf
DATABASE_URL=$PERF_DB pnpm --filter @erp/database db:deploy
DATABASE_URL=$PERF_DB SEED_OWNER_EMAIL=owner@perf.local SEED_OWNER_PASSWORD=OwnerPass1 pnpm --filter @erp/database db:seed
psql "$PERF_DB" -f packages/database/perf/volume.sql      # takes about a minute
```

Then start an API against it (`DATABASE_URL=$PERF_DB PORT=4300 node apps/api/dist/main.js`) and run `apps/api/perf/timings.mjs` or `apps/api/perf/load.mjs`. See `docs/PHASE-10-REPORT.md` for results.
