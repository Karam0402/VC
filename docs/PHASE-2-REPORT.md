# Phase 2 report: authentication, user roles and backend foundation

Date: 7 Dec 2026

## Completed

### API foundation (`apps/api`)

| Feature | Where |
|---|---|
| NestJS 12 app (ESM), bundled with tsup + SWC (keeps decorator metadata), dev watch mode | `apps/api/src/main.ts`, `tsup.config.ts` |
| Environment validated at startup with zod; refuses weak secrets, and refuses dev-only SMS/mail providers in production | `src/config/env.ts` |
| Prisma 7 service (pg driver adapter) and Redis service | `src/common/prisma.service.ts`, `src/common/redis.ts` |
| One error format for every failure (`{ error: { code, message, details, requestId } }`); database and framework internals never leak | `src/common/all-exceptions.filter.ts`, `errors.ts` |
| Request validation with the shared zod schemas from `@erp/validation` (unknown fields stripped, field-level errors) | `src/common/zod.pipe.ts` |
| Structured JSON logs (pino) with request id, secrets redacted (passwords, OTPs, tokens, cookies) | `src/app.module.ts` |
| Helmet security headers, strict CORS allow-list, 1 MB body limit, `x-powered-by` hidden, proxy-aware client IP | `src/app.setup.ts` |
| Rate limiting backed by Redis (works across multiple API instances): 120/min default, 10/min on login and OTP verify, 5/min on OTP send and forgot-password | `src/common/redis-throttler.storage.ts` |
| Idempotency for money and stock endpoints (`@Idempotent()`): replays stored responses for 24 h, rejects concurrent duplicates and key reuse with a different body | `src/common/idempotency.interceptor.ts` |
| Audit log service (writes inside the business transaction when given one) | `src/common/audit.service.ts` |
| Gap-free GST document numbering per branch and financial year (`INV/MAIN/2026-27/000001`) | `src/common/document-number.service.ts` |
| Health checks `/health/live` and `/health/ready` (database + Redis) | `src/health/` |
| Swagger UI at `/api/docs`, JSON at `/api/docs-json` | `src/app.setup.ts` |

### Authentication

| Flow | Endpoint(s) | Notes |
|---|---|---|
| Mobile number + OTP login/registration | `POST /auth/otp/request`, `/auth/otp/verify` | 6 digits, HMAC-hashed at rest, 5 min expiry, 5 wrong attempts max, single use, newest code only, 30 s resend cooldown, 3 codes per number per 15 min, 10 per IP per hour |
| Email registration and login | `POST /auth/register`, `/auth/login` | Argon2id (OWASP parameters), same error and timing for unknown email and wrong password |
| Google sign-in | `POST /auth/google` | Verifies the ID token against the web/Android/iOS client ids; links to an existing account only if Google verified the email |
| Refresh tokens | `POST /auth/refresh` | Rotated on every use, stored as SHA-256; reuse of an old token revokes the whole chain. Browsers get an httpOnly `SameSite=Strict` cookie; Android/iOS get the token in the body for secure storage |
| Logout / logout everywhere | `POST /auth/logout`, `/auth/logout-all` | Access tokens stop working immediately (session cache invalidated) |
| Forgot / reset password | `POST /auth/password/forgot`, `/auth/password/reset` | Emailed single-use link (30 min) or phone OTP; never reveals whether an account exists; signs out every device; audited |
| Change password | `POST /auth/password/change` | Keeps this device signed in, signs out the others |
| Verify phone for email accounts | `POST /auth/phone/verify` | |
| Current user | `GET /auth/me` | Profile, roles, effective permissions, active branch |
| Referral codes | | Every customer gets an 8-character code; a code entered at sign-up is recorded (bonus points are awarded in Phase 5 on first order) |

### Roles and permissions

| Feature | Endpoint(s) |
|---|---|
| Global guards: every route needs a token unless marked public; `@RequirePermissions(...)` and `@UserTypes(...)` | `src/auth/guards.ts` |
| Permissions resolved per session from the database and cached in Redis for 60 s; changes to roles, permissions or account status apply immediately | `src/auth/auth-state.service.ts` |
| Branch-scoped roles: staff act on their home branch or `X-Branch-Id`; a branch-only role does not work in other branches | |
| List permissions, list/create/update/delete roles, set a role's permissions | `GET /permissions`, `GET/POST /roles`, `PATCH/DELETE /roles/:id`, `PUT /roles/:id/permissions` |
| Assign roles to a staff account | `PUT /users/:id/roles` |
| Safety rules: Owner role always has every permission; built-in roles cannot be deleted; only an owner can grant or remove Owner; the last owner cannot be removed; customers cannot hold staff roles; every change is audited | |

### Customer profile

| Feature | Endpoint(s) |
|---|---|
| View and update profile (name, email, avatar, birthday, anniversary) | `GET/PATCH /me` |
| Address book with exactly one default, soft delete, ownership checks | `GET/POST /me/addresses`, `PATCH/DELETE /me/addresses/:id`, `POST /me/addresses/:id/default` |

## Tests run

All against real PostgreSQL 16 and Redis 7, run three times in a row with the same result.

| Suite | Result |
|---|---|
| `apps/api` end-to-end tests (OTP, email/password, Google, refresh rotation and reuse detection, cookies, logout, blocked accounts, forged/expired tokens, password reset by link and OTP, RBAC incl. live permission changes, branch scope, owner protection, addresses and ownership, idempotency incl. concurrency, rate limits, security headers, error envelope, mass-assignment, document numbering incl. rollback and concurrency, health, Swagger) | 61 / 61 pass |
| `packages/database` integration tests (from Phase 1) | 21 / 21 pass |
| `packages/shared-types` and `packages/validation` unit tests | 30 / 30 pass |
| Type check, all packages | Pass |
| Production build (`pnpm --filter @erp/api build`) and a manual smoke run: health, Swagger, owner login | Pass |

## Errors found and fixed

* A mistyped referral code used up the customer's OTP, forcing them to request a new one. The referral code is now checked before the OTP.
* The production bundle could not start because it imported the Prisma Postgres adapter without declaring it. Added it to the API's dependencies.
* Changing a password would also have signed out the current device. Fixed so only the other devices are signed out.

## Pending

* **Real SMS and email delivery.** OTPs and reset emails are printed to the server log in development. The API refuses to start in production until a real SMS gateway (DLT-registered, e.g. MSG91) and an email service are connected, which needs the business's accounts.
* **Swagger request schemas.** Swagger lists every route, but request bodies are validated by zod and are not yet shown as schemas there. Generating them from the zod schemas is planned with Phase 3.
* **Staff account creation and POS PIN login** come with Phase 9 (staff) and Phase 7 (POS). Until then staff accounts are created by the seed or directly in the database.
* Account status changes by an admin (block/unblock a customer) get their endpoint in Phase 6; the cache invalidation they need already exists.
* Wishlist, loyalty history, recently viewed and device tokens under `/me` arrive with Phases 4 and 5.

## Next: Phase 3 (products and categories)

Category tree, products with variants, add-ons, images (Cloudinary or S3 signed uploads), availability, custom cake options, banners, reviews moderation, the home feed with Redis caching and search.
