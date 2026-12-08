# Security review (Phase 10)

A review of the API, admin app, customer website and customer app against the main OWASP ASVS 4.0 level 2 areas. Each control below is checked by an automated test unless marked "by design" (checked by reading the code).

Result: **no high or critical findings open.** Three moderate advisories remain in build-time dependencies (see the last section).

## What was checked

| ASVS area | Control | How it is checked |
|---|---|---|
| V2 Authentication | Passwords hashed with argon2id (OWASP parameters); at least 8 characters with upper and lower case letters and a number | `auth-password.test.ts` |
| V2 | Phone OTP: 6 digits, stored hashed, expires in 5 minutes, at most 5 wrong tries | `auth-otp.test.ts` |
| V2 | Sign-in, OTP and reset routes rate limited (5–30 a minute) | `auth-*.test.ts` |
| V3 Sessions | Short-lived access token (HS256 only); refresh tokens rotate, and reuse of an old one revokes the whole chain | `auth-tokens.test.ts` |
| V3 | Tokens with `alg: none`, a forged signature, garbage or an expired time are refused | `security.test.ts` |
| V3 | Deactivating a staff member or resetting a password signs them out everywhere | `staff.test.ts` |
| V4 Access control | Every non-public route refuses a request with no token (401) | `security.test.ts` route matrix, built from the live route list so new routes are covered automatically |
| V4 | Every staff route refuses a customer (403); every permission route refuses staff with no roles (403) | `security.test.ts` route matrix |
| V4 | Branch scoping: an unknown or unassigned `X-Branch-Id` is refused | `security.test.ts`, `rbac.test.ts` |
| V4 | Customers can only see their own orders, addresses, notifications | `commerce.test.ts`, `me.test.ts` |
| V5 Input | Every body and query is validated with zod; unknown fields are dropped (no mass assignment, for example `type` or `loyaltyBalance` on `PATCH /me`) | `security.test.ts` |
| V5 | Database access through Prisma parameters or `Prisma.sql` templates; SQL text in search boxes is harmless | `security.test.ts` |
| V5 | Search text: `%` and `_` are searched as typed, not as wildcards | `commerce.test.ts` |
| V5 | Request bodies over 1 MB are refused (413) | `security.test.ts` |
| V5 | CSV and Excel exports prefix cells starting with `= + - @` so spreadsheets don't run them as formulas | `security.test.ts` |
| V5 | Announcement links must be a page of the shop (start with `/`), so they can't send customers to another site | `security.test.ts` |
| V7 Errors and logs | Errors return a code, a message and a request id, never stack traces or SQL | `security.test.ts` |
| V7 | Passwords, tokens, OTPs and authorization headers are redacted in logs | by design (pino redact list in `app.module.ts`) |
| V7 | Sensitive changes (roles, prices, refunds, stock, staff, announcements) go to the audit log with who and when | per-module tests |
| V8 Data protection | Customer phone numbers are shown as the last four digits in reports | `staff.test.ts` |
| V9 Communications | HTTPS is enforced by the load balancer (Phase 11); HSTS header is sent | `security.test.ts` headers check |
| V10 Malicious code | Dependency audit in CI (`pnpm audit`), lockfile committed | CI |
| V11 Business logic | Idempotency keys on orders and bills; a repeated request returns the first result | `commerce.test.ts`, `pos.test.ts` |
| V11 | Stock can't go negative under concurrent sales; prices and GST are worked out on the server, never trusted from the client | `pos.test.ts`, `commerce.test.ts`, load test |
| V12 Files | Image uploads go straight to Cloudinary with a short-lived signature from the server; files never pass through the API | by design |
| V13 API | Razorpay webhooks and payment callbacks are verified by HMAC signature | `commerce.test.ts` |
| V13 | Swagger docs are off in production unless `SWAGGER_ENABLED=true` is set on purpose | by design (`env.ts`) |
| V14 Configuration | Security headers (Helmet): `X-Content-Type-Options`, `X-Frame-Options`, `Strict-Transport-Security`, `Content-Security-Policy`; `X-Powered-By` removed | `security.test.ts` |
| V14 | Production refuses to start with console SMS or email, short secrets or missing settings | `security.test.ts`, `env.ts` |
| V14 | No secrets in the web or mobile bundles: only `NEXT_PUBLIC_*` / `EXPO_PUBLIC_*` values (API URL, public keys) reach the browser or phone | by design |

## Fixed in this phase

- **Announcement audience at scale.** Counting or sending to "customers who haven't ordered in 60 days" crashed with 50,000 customers (too many database parameters). Counting and sending now run as single SQL statements. Sending to 50,000 customers is one insert.
- **Order search and date filter.** Searching while a date was picked ignored the date. Both now apply.
- **Dependencies.** Upgraded `nodemailer` to 10.6 and forced safe versions of `ws`, `uuid` and `effect`, which came in through other packages.
- **Swagger** is now off by default in production.
- **Announcement links** are limited to pages of the shop.

## Open advisories (moderate, accepted)

| Package | Comes from | Why it is accepted |
|---|---|---|
| `minimatch` (2 advisories, ReDoS / escape) | `expo` → `@expo/fingerprint` | Only runs on the developer's machine during app builds, on our own file patterns. Not shipped in the app. Will clear when Expo updates. |
| `glob` (absolute ignore pattern) | `exceljs` → `archiver` → `archiver-utils` | `exceljs` never calls `glob` when writing a workbook in memory, which is all the API does. Will clear when exceljs updates archiver. |

## Still to do outside the code (Phase 11)

- A penetration test by an outside firm before launch is recommended, especially for payments.
- Turn on the database's encryption at rest and automated backups, and keep secrets in the cloud secret manager.
- Web application firewall and DDoS protection on the load balancer.
