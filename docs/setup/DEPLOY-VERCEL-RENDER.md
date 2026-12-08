# Putting Velvet Crust online for free (velvetcrust.in)

| Part | Where it runs (free plan) | Address |
|---|---|---|
| Customer shop (`apps/web/customer`) | Vercel Hobby | https://velvetcrust.in and https://www.velvetcrust.in |
| Admin (`apps/web/admin`) | Vercel Hobby | https://admin.velvetcrust.in |
| API server (`apps/api`) | Render Free, Singapore | https://api.velvetcrust.in |
| Redis | Render Free Key Value, Singapore | private, only the API reaches it |
| Database (Postgres) | Neon Free, Singapore | private connection string |
| Domain DNS | GoDaddy | |

**Why three services?** Vercel only runs websites. The API is a server that keeps running and needs a
database, so it goes to Render, and the database goes to Neon (Render's own free database is deleted after 30 days).

## What "free" means here

- **Vercel Hobby is for personal, non-commercial use.** A shop that takes orders counts as commercial, so
  Vercel can ask you to move to Pro ($20 a month) later.
- **The API sleeps.** Render's free server stops after 15 minutes with no visitors. The next visitor waits
  about a minute while it wakes up. Background jobs (cancelling unpaid orders, staff alerts) only run while
  it is awake. To keep it awake, add a free 10-minute ping at https://cron-job.org to
  `https://api.velvetcrust.in/api/v1/health/live` (the 750 free hours a month cover one server all month).
- **Redis is not saved.** It is cleared whenever the API restarts. It only holds short-lived things like
  rate limits, so nothing important is lost.
- **Database:** Neon Free gives 1 GB, plenty for a bakery to start. It pauses after 5 minutes idle and wakes
  in under a second.
- **No SMS OTP and no emails yet.** Mobile-number sign-in and password reset emails are switched off
  (`SMS_PROVIDER=disabled`, `MAIL_PROVIDER=disabled`). Customers sign in with email and password, or Google.
  Render Free also blocks email (SMTP) ports. Turn these on later with MSG91 and an email service.

Order: Neon, then Render, then Vercel, then GoDaddy.

---

## Step 1: Neon (database)

1. Sign up at https://neon.com with GitHub or Google.
2. Create a project: name `velvetcrust`, region **AWS Asia Pacific (Singapore)**.
3. Click **Connect**, turn **Connection pooling** off, and copy the connection string. It looks like
   `postgresql://USER:PASSWORD@ep-xxxx.ap-southeast-1.aws.neon.tech/neondb?sslmode=require`.
   Keep it private.

## Step 2: Render (API and Redis)

1. Sign up at https://dashboard.render.com with GitHub.
2. **New +** → **Blueprint** → pick **karam0402/vc**, branch **main**.
3. Render shows `velvetcrust-api` and `velvetcrust-redis`, both Free. Fill in:
   - `DATABASE_URL`: the Neon connection string.
   - `SEED_OWNER_EMAIL`, `SEED_OWNER_PHONE` (like `+919876543210`), `SEED_OWNER_PASSWORD`: your admin login.
4. Click **Apply**. The first build takes 5 to 10 minutes. On start the API creates the database tables
   and your owner account.
5. When it shows **Live**, open `https://velvetcrust-api.onrender.com/api/v1/health/live` (Render shows the
   exact address). It should answer "ok".

## Step 3: Vercel (shop and admin)

Two projects from the same repository.

**Shop:** https://vercel.com → sign up with GitHub → **Add New… → Project** → import **karam0402/vc**.
- Project name `velvetcrust-shop`, **Root Directory** `apps/web/customer`, framework Next.js.
- Environment Variables:

  | Name | Value |
  |---|---|
  | `API_ORIGIN` | `https://velvetcrust-api.onrender.com` (switch to `https://api.velvetcrust.in` after Step 4) |
  | `NEXT_PUBLIC_SITE_URL` | `https://velvetcrust.in` |
  | `NEXT_PUBLIC_STORE_NAME` | `Velvet Crust` |
  | `NEXT_PUBLIC_PHONE_LOGIN` | `false` |

- **Deploy**, then **Settings → Domains**: add `velvetcrust.in` and `www.velvetcrust.in`.

**Admin:** same, with project name `velvetcrust-admin`, Root Directory `apps/web/admin`, variables
`API_ORIGIN` and `NEXT_PUBLIC_STORE_NAME`, and domain `admin.velvetcrust.in`.

`API_ORIGIN` is read when the site is built, so after changing it click **Redeploy**.

## Step 4: GoDaddy (point the domain)

1. https://www.godaddy.com → **My Products** → **velvetcrust.in** → **DNS**.
2. Delete the default **A** record for `@` ("Parked") and the default **CNAME** for `www`.
3. Add (use the exact values Vercel and Render show, these are the usual ones):

   | Type | Name | Value |
   |---|---|---|
   | A | `@` | the IP Vercel shows (often `76.76.21.21`) |
   | CNAME | `www` | the value Vercel shows (often `cname.vercel-dns.com`) |
   | CNAME | `admin` | the value Vercel shows |
   | CNAME | `api` | `velvetcrust-api.onrender.com` |

4. Wait 30 minutes to a few hours. Vercel and Render make the https certificates themselves.
5. Set `API_ORIGIN` to `https://api.velvetcrust.in` in both Vercel projects and redeploy.

## Step 5: Check

- https://velvetcrust.in shows the shop. Products appear after you add them in the admin.
- https://admin.velvetcrust.in: sign in with the owner email and password.

## Later

- Every merge to **main** redeploys everything.
- Mobile app builds: `EXPO_PUBLIC_API_URL=https://api.velvetcrust.in/api/v1`.
- Razorpay: add `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` in Render's
  Environment tab, and set the webhook to `https://api.velvetcrust.in/api/v1/payments/razorpay/webhook`.
- Phone OTP: get MSG91 with a DLT template, then set `SMS_PROVIDER=msg91`, `MSG91_AUTH_KEY`,
  `MSG91_TEMPLATE_ID` in Render and `NEXT_PUBLIC_PHONE_LOGIN=true` in the Vercel shop.
