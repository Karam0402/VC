# Phase 11 report: deployment and documentation

Everything needed to run the ERP in production is now in the repository:

- container images that were built and run here;
- infrastructure code for AWS Mumbai;
- a deploy pipeline with approval for production;
- backups with a tested restore drill;
- alarms;
- app store build settings;
- runbooks and a staff guide.

Going live needs the business's own accounts and keys (AWS, domain, MSG91, SMTP, Razorpay, the app stores). Those steps, and the decisions only you can make, are listed at the end.

While preparing for production I found and fixed four things that would have broken or blocked go-live. They are in the next section.

## Fixed for go-live

- **OTP SMS in production.** The API could only print OTPs to its log, and it correctly refuses to start that way in production. So production couldn't have started at all. It now sends OTPs through **MSG91**, an Indian DLT-registered gateway, using one approved template. If an SMS fails, the customer sees "We couldn't send the code just now" and can retry at once. The code is never logged.
- **Running more than one API container.**
  - Kitchen screens connected to one container missed tickets created on another. Updates are now shared through Redis. This was tested with two API processes: a bill on one reached a kitchen screen on the other.
  - Staff alerts could be sent twice. Now only one container runs them each time, using a Redis lock.
- **Account deletion.** Both Google Play and the App Store reject apps where customers can't delete their account.
  - Customers can now delete theirs on the website (Account → Security) and in the app (Account → My profile).
  - This erases their name, phone, email, addresses, wishlist, points, push tokens and inbox, and signs them out everywhere.
  - Orders and invoices stay, without contact details, because GST law requires them.
  - The same phone number can sign up again as a new customer.
- **Staff passwords.** Staff can now change their own password from **My day**. Before, only a manager could set it.
- **Seed safe to rerun.** Running the setup seed again would have brought back opening hours, delivery slots and the first till after the owner had changed or removed them. It now only creates those with a brand-new branch.

## Completed

### Container images (`infrastructure/docker/`)

| Image | Size | Checked here |
|---|---|---|
| API (`api.Dockerfile`, target `runtime`) | ~1 GB | Started in production mode against a fresh database. Readiness check passes, runs as a non-root user, Swagger is off, logs are JSON, and it shuts down cleanly on stop. |
| Migrations (`api.Dockerfile`, target `migrate`) | | Applied every migration to an empty database. The same image creates the first owner account. |
| Admin (`web.Dockerfile`, `APP=admin`) | 410 MB | Sign-in page served. Signing in through it works and sets a secure, HTTP-only refresh cookie. |
| Customer website (`web.Dockerfile`, `APP=customer`) | | Home page and `robots.txt` served |

The API image is the same for staging and production. The two website images are built per environment, because their public settings (site address, shop name) are fixed when the image is built.

### AWS infrastructure (`infrastructure/aws/`, Terraform)

Everything runs in the Mumbai region:
- **Networking:** a private network across two availability zones. Only the load balancer is public.
- **Containers:** Fargate. The API runs 2–6 containers and scales on CPU; the websites run 2 each. A failed release rolls back by itself.
- **Database:** PostgreSQL 16 with a standby in a second zone, encryption, and 14-day point-in-time recovery.
- **Redis:** TLS, a password and a replica.
- **Traffic:** HTTPS with an AWS certificate, and a web firewall with AWS managed rules and a per-IP rate limit.
- **Secrets:** Secrets Manager holds every key. The containers can read them, but the app itself gets no other AWS rights.
- **Images:** ECR registries with image scanning.
- **Monitoring:** CloudWatch logs and a dashboard. Email alarms cover a site going down, API errors over 2%, a slow API, database CPU and storage, Redis memory, and bursts of logged errors. There are also outside-in health checks.
- **Backups:** AWS Backup keeps weekly copies for a year and monthly copies for 8 years (GST records), in a locked vault.
- **Deploys:** GitHub signs in to AWS with short-lived tokens, so no AWS keys are stored in GitHub.

Rough cost is US$350–450 a month for production and about $150 for staging. The breakdown is in [infrastructure/aws/README.md](../infrastructure/aws/README.md).

**Not applied or validated yet.** The code is formatted, but `terraform validate` couldn't run here because the Terraform registry is blocked in this environment. Run `terraform plan` on first use and expect small fixes.

### Deploy pipeline (`.github/workflows/deploy.yml`)

- Every merge to `main` deploys to staging. Production is started by hand and needs approval from a named reviewer.
- Each run:
  1. Builds the four images, tagged with the commit.
  2. Runs database migrations as a one-off task and stops if they fail.
  3. Rolls out the API, then the two websites.
  4. Smoke-tests all three addresses.
- Old containers keep serving until the new ones are healthy.
- The existing CI workflow is unchanged and still runs on every pull request.

### Backups and restore drill (`infrastructure/scripts/`)

- `backup.sh` takes a compressed `pg_dump` with a checksum.
- `restore-drill.sh` restores a backup into a throwaway database and checks it:
  - every table's row count matches the source;
  - stock levels equal the ledger;
  - no bill or order number is repeated;
  - every bill's payments cover its total;
  - no order lines are orphaned.
- **Drill on a year of test data** (120,000 orders, 120,000 bills, 50,000 customers): the backup took 4 seconds (42 MB), the restore took 4 seconds, and all checks passed.
- On its first run the drill caught that the performance test data had sales without matching opening stock. That was a flaw in the test data, not the app. The script that creates the test data is fixed.

### Mobile app release (`apps/mobile/customer-app/eas.json`)

- Three build profiles: `development`; `preview` (internal APK and iPhone builds pointing at staging); and `production` (store builds, version numbers go up automatically).
- Submission goes to the Play internal track as a draft and to TestFlight.
- JavaScript-only fixes can go out without a store review (EAS Update).
- The Android and iOS bundles still compile.

### Documentation

| Document | For |
|---|---|
| [Go-live setup](../infrastructure/aws/README.md) | One-time AWS, domain, secrets and GitHub setup, cost, design choices |
| [Runbooks](runbooks/RUNBOOKS.md) | Deploy, roll back, first owner, restore (point-in-time, backup vault, dump), monthly drill, what each alarm means, rotating keys, festival scaling, shop-floor problems, permissions in future releases |
| [App store release](release/APP-STORE-RELEASE.md) | Accounts, privacy and data-safety answers, build, test, submit, over-the-air fixes |
| [Staff guide](guides/ADMIN-USER-GUIDE.md) | Every admin screen in plain words: counter billing, orders, kitchen, production, stock, purchasing, customers, catalogue, staff, reports, settings |
| [Deployment index](../infrastructure/deployment/README.md) | Where everything is |

## Tests

| Suite | Result |
|---|---|
| API (vitest, real Postgres and Redis) | 196 / 196: 4 new for MSG91, the production settings check and account deletion |
| Packages | 81 / 81 |
| Admin browser tests (Playwright) | 20 / 20: 1 new, a staff member changes their password |
| Website browser tests (Playwright) | 14 / 14: 1 new, a customer deletes their account and can't sign in again |
| Type check and lint, all apps and packages | pass |
| Mobile bundle compile (Android and iOS) | pass |
| Docker images built and run in production mode | pass |
| Two API processes sharing kitchen updates | pass |
| Backup and restore drill on a year of data | pass |
| Terraform | formatted; **not validated against AWS** |
| Deploy workflow | YAML valid; **not run** (needs the AWS account) |
| Maestro mobile flows | **not run** (needs a phone or emulator) |

## Pending (needs you)

Everything below needs your accounts, money or decisions. I can't do it from here.

1. **AWS account** (Mumbai region), with billing alerts and MFA. Then follow [infrastructure/aws/README.md](../infrastructure/aws/README.md), which takes about an hour with me.
2. **Domain name** and a Route 53 hosted zone for it.
3. **MSG91 account**: DLT registration (entity and sender ID with TRAI through MSG91), an approved OTP template, the auth key and template ID. DLT approval usually takes 2–7 working days, so start this first.
4. **Email sending** (SMTP): Amazon SES in Mumbai, Zoho Mail or Google Workspace, with a verified sender like `orders@<domain>`.
5. **Razorpay live keys** and the webhook secret (after Razorpay's KYC), plus Cloudinary, the Google Maps key, Firebase (push) and WhatsApp when ready.
6. **Google Play** (US$25) and **Apple Developer** (US$99 a year) accounts; organisation accounts need a D-U-N-S number.
7. **Privacy policy and terms** pages written for your business. Both stores require them, and the DPDP Act expects a clear notice. I can draft them for your lawyer to check.
8. **UAT sign-off.** Try the staging site and app with real staff for a few days: counter billing, an online order end to end, production, a stock count, day close. Note anything that doesn't fit how the shop works.
9. Still open from earlier phases:
   - the accountant's check of the `MAIN/B26/000042` number format;
   - GSTIN, FSSAI number, branch address and state code;
   - the printer model;
   - the staff list;
   - cost prices for made-to-order items.

## Pending (after go-live)

- An outside penetration test, especially of payments.
- First run of the Maestro flows on a staging build, and a manual screen-reader pass.
- Second NAT gateway if you want full protection from one AWS zone failing (about US$45 a month more).

## Run it

Locally with the production images:

```bash
docker build -f infrastructure/docker/api.Dockerfile -t erp-api .
docker build -f infrastructure/docker/api.Dockerfile --target migrate -t erp-migrate .
docker build -f infrastructure/docker/web.Dockerfile --build-arg APP=admin --build-arg API_ORIGIN=http://localhost:4000 -t erp-web-admin .
docker run --rm --network host -e DATABASE_URL=... erp-migrate
docker run --rm --network host -e NODE_ENV=production -e DATABASE_URL=... -e REDIS_URL=... \
  -e JWT_ACCESS_SECRET=... -e OTP_HASH_SECRET=... -e CORS_ORIGINS=http://localhost:3001 \
  -e SMS_PROVIDER=msg91 -e MSG91_AUTH_KEY=... -e MSG91_TEMPLATE_ID=... -e MAIL_PROVIDER=smtp -e SMTP_URL=... erp-api
```

Restore drill: see [runbooks section 5](runbooks/RUNBOOKS.md#5-monthly-restore-drill).
