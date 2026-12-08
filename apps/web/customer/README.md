# apps/web/customer: customer storefront (Next.js)

Built in **Phase 4** (catalogue, account, custom cake builder) and **Phase 5** (cart, checkout, Razorpay, tracking).

Stack: Next.js 16 App Router, TypeScript, Tailwind CSS 4 with tokens from `@erp/ui`, forms validated with `@erp/validation`, data from the REST API only (no direct database access, no secrets in the bundle; only `NEXT_PUBLIC_API_URL`, the Razorpay key id and the restricted Maps browser key are public).
