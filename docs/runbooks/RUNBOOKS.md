# Runbooks

For whoever looks after the system in production. Commands assume the AWS CLI is signed in to the right account, `ENV=production` (or `staging`) and `CLUSTER=erp-$ENV`. Times are IST.

## Contents

1. Deploy a release
2. Roll back
3. First owner account
4. Restore the database
5. Monthly restore drill
6. Alarms: what each one means and what to do
7. Rotate a secret or key
8. Scale up for a festival
9. Common shop-floor problems
10. Releases that add permissions

---

## 1. Deploy a release

- **Staging:** merge the pull request into `main`. The Deploy workflow builds the images, runs database migrations, rolls out the API, then the two websites, and smoke-tests them.
- **Production:** GitHub → Actions → Deploy → Run workflow → `production`. A required reviewer approves it. Deploy outside shop rush hours (before 10:00 or after 22:00) when the release includes migrations.
- ECS keeps the old containers serving until the new ones pass health checks. If they never do, ECS rolls back by itself and the workflow fails.
- Watch: CloudWatch dashboard `erp-production`, and the workflow's smoke test step.

## 2. Roll back

Code only (no migration problem): run the Deploy workflow again from the last good commit (Actions → Deploy → the last green run → Re-run all jobs). Or point the services at the previous task definition revision:

```bash
aws ecs update-service --cluster $CLUSTER --service api --task-definition $CLUSTER-api:<previous-revision>
aws ecs update-service --cluster $CLUSTER --service customer --task-definition $CLUSTER-customer:<previous-revision>
aws ecs update-service --cluster $CLUSTER --service admin --task-definition $CLUSTER-admin:<previous-revision>
```

Migrations are written to work with the previous version (add first, remove later), so rolling code back is safe. Never edit or delete an applied migration; fix forward with a new one. If a migration corrupted data, see section 4.

## 3. First owner account

Once, right after the first deploy to an empty database:

```bash
aws ecs run-task --cluster $CLUSTER --launch-type FARGATE --task-definition $CLUSTER-migrate \
  --network-configuration "awsvpcConfiguration={subnets=[<private-subnets>],securityGroups=[<app-sg>]}" \
  --overrides '{"containerOverrides":[{"name":"migrate","command":["pnpm","exec","tsx","prisma/seed.ts"],
    "environment":[{"name":"SEED_OWNER_EMAIL","value":"owner@yourbakery.in"},{"name":"SEED_OWNER_PHONE","value":"+9198XXXXXXXX"},
    {"name":"SEED_OWNER_PASSWORD","value":"<temporary password>"},{"name":"SEED_BUSINESS_NAME","value":"<Business name>"}]}]}'
```

This adds roles, permissions, GST rates, default categories, cake options, expense categories, the `MAIN` branch with opening hours, delivery slots and one till, and the owner. Sign in at `https://admin.<domain>`, change the password, then fill in Business details (GSTIN, FSSAI, address, state code). It is safe to run again: nothing that exists is changed. Don't run it with owner details twice.

## 4. Restore the database

**Point-in-time (most cases: a bad import, a mistaken bulk change).** RDS restores to a *new* instance; nothing is overwritten.

```bash
aws rds restore-db-instance-to-point-in-time --source-db-instance-identifier erp-$ENV \
  --target-db-instance-identifier erp-$ENV-restore-$(date +%m%d%H%M) \
  --restore-time 2026-12-24T09:15:00+05:30 --db-subnet-group-name erp-$ENV \
  --vpc-security-group-ids <data-sg> --db-parameter-group-name erp-$ENV-pg16
```

Then either copy the damaged rows back from the restored copy (preferred: no downtime, keeps later sales), or switch fully:
1. Put the shop in maintenance: scale `customer` and `api` to 0 (`aws ecs update-service --desired-count 0`). Counters switch to paper bills for the gap.
2. Update `DATABASE_URL` in the `erp/<env>/api` secret to the restored instance's address.
3. Scale back up (`api` to 2, then `customer` and `admin`), check `/api/v1/health/ready`, and re-enter any paper bills.
4. Later, rename instances or import the new one into Terraform.

**From a weekly or monthly backup (AWS Backup):** AWS console → Backup → Vaults → `erp-<env>-vault` → pick the recovery point → Restore. Then continue from step 1 above.

**From a logical dump** (`infrastructure/scripts/backup.sh`): `pg_restore --no-owner --dbname=<new database> erp-YYYYMMDD-HHMM.dump`.

## 5. Monthly restore drill

First Monday of the month, on staging (takes about 15 minutes):

```bash
DATABASE_URL=<production read-only URL> infrastructure/scripts/backup.sh /tmp/drill
SOURCE_URL=<same> SCRATCH_URL=postgresql://.../erp_restore_drill infrastructure/scripts/restore-drill.sh /tmp/drill/erp-*.dump
```

It restores into a throwaway database and checks: every table's row count matches the source, stock levels equal the ledger, no repeated bill or order numbers, every bill's payments cover its total, and no orphaned order lines. Record the date, the restore time and the result in the ops log. Delete the dump after the drill: it holds customer data.

Last drill (Phase 11, a year of test data: 120,000 orders, 120,000 bills, 50,000 customers): backup 4 s (42 MB), restore 4 s, all checks passed.

## 6. Alarms

Alarms arrive by email from AWS (topic `erp-<env>-alerts`).

| Alarm | Meaning | First steps |
|---|---|---|
| `…-api-down`, `…-customer-down`, `…-admin-down` | No healthy containers | ECS → service → Events and stopped tasks' reason. Common: a missing secret after a key change (the API logs `Invalid environment configuration`), the database unreachable, out of memory. Roll back if it started with a deploy. |
| `…-api-errors` | Over 2% of API requests fail | CloudWatch Logs `/erp/<env>/api`, filter `{ $.level >= 50 }`. Each error has a `requestId` that staff see on screen. |
| `…-api-slow` | 95% of requests slower than 2 s | Database CPU and Performance Insights (top SQL). Check for a long report export. Scale the API (section 8) if CPU is high. |
| `…-db-cpu` | Database busy for 15 minutes | Performance Insights → top SQL. A year-long report or export during rush hour is the usual cause. |
| `…-db-storage` | Under 5 GB free | Storage grows automatically up to 500 GB. If it hit the limit, raise `max_allocated_storage` in `data.tf`. |
| `…-redis-memory` | Redis over 80% | Usually a burst of carts or rate-limit keys; they expire. Move to a larger `redis_node_type` if it persists. |
| `…-api-logged-errors` | Over 20 errors logged in 5 minutes | Often an outside service: MSG91 (customers can't get OTPs), Razorpay, SMTP, Firebase. The log line names it. Check the provider's status page and our keys. |

## 7. Rotate a secret or key

1. Create the new key at the provider (Razorpay, MSG91, Cloudinary…). Keep the old one working.
2. Secrets Manager → `erp/<env>/api` → edit the value.
3. Restart the API so it reads the new value: `aws ecs update-service --cluster $CLUSTER --service api --force-new-deployment`.
4. Check health, then revoke the old key.

`JWT_ACCESS_SECRET`: changing it signs everyone out of the apps once (they sign in again). `OTP_HASH_SECRET`: codes already sent stop working. Database password: change it in RDS and the secret's `DATABASE_URL` together, then restart.

## 8. Scale up for a festival

Diwali, Christmas, New Year's Eve and Raksha Bandhan bring 3–5 times normal orders.
- The API scales itself between `api_count` and three times that on CPU. Raise the floor a day before: `terraform apply -var api_count=4`.
- Websites: `aws ecs update-service --cluster $CLUSTER --service customer --desired-count 4`.
- Database: the load test handled about 30 times a busy bakery's normal peak on one API container with this database size, so the database is rarely the limit. If `db-cpu` alarms, move to `db.t4g.large` (a few minutes of failover with Multi-AZ). Do it the week before, not on the day.
- Raise delivery slot capacities in Store & delivery, and plan production from the Production → Daily plan page.

## 9. Common shop-floor problems

| Problem | What to do |
|---|---|
| Customers say the OTP never arrives | Check `api-logged-errors` and the MSG91 dashboard (credit balance, DLT template status). Customers with an email can sign in with a password meanwhile. |
| "Online payment isn't available" | Razorpay keys missing or wrong in the secret. Cash on delivery and pay at store still work. |
| Till shows "shift already open" after a PC broke | The cashier signs in on another device, opens Point of sale and closes their shift from the shift menu with a cash count. |
| Receipt doesn't print | The printer must be set as the browser's printer for that till, paper 58 or 80 mm. "Download for thermal printer" gives an ESC/POS file as a fallback. |
| Kitchen screen not updating | Reload the page. It reconnects by itself; if many screens fail, check the API alarm. |
| Stock looks wrong | Stock → item → ledger shows every movement with who and why. Fix with a stock count; never edit the database. |
| Wrong bill | Cancel it (manager PIN) or return items for a credit note. Bills and credit notes are never deleted, for GST. |

## 10. Releases that add permissions

Until go-live, new permissions reached databases through the seed. From go-live on, a release that adds a permission code in `packages/shared-types` must also add a migration that inserts it and grants it to the Owner role, so owners see the new screen straight away:

```sql
INSERT INTO permissions (id, code, module) VALUES (gen_random_uuid(), 'reports.schedule', 'reports') ON CONFLICT (code) DO NOTHING;
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p WHERE r.code = 'OWNER' AND p.code = 'reports.schedule' ON CONFLICT DO NOTHING;
```

Other roles get it by hand in Roles & permissions. Don't rerun the seed for this.
