# Phase 3 report: products and categories

Date: 7 Dec 2026

## Database refinements

New migration `catalogue_refinements` (see `docs/database/SCHEMA.md#migrations`):
* Typo-tolerant product search (`pg_trgm` trigram index on product names).
* SEO title and description on products for the web storefront.
* `daily_limit` on product availability: how many units can be sold per day (made-to-order capacity, e.g. 20 designer cakes). Enforced at checkout in Phase 5.
* Extra integrity checks: one "every day" availability rule per product and branch, non-negative add-on and cake option prices, a category cannot be its own parent.

## Completed

### Categories
| Feature | Endpoint(s) |
|---|---|
| Unlimited nesting, food/bakery type, banner and image, display order, show on home | `GET/POST /admin/categories`, `PATCH/DELETE /admin/categories/:id` |
| Reorder siblings | `POST /admin/categories/reorder` |
| Public tree (cached) and category page with subcategories | `GET /categories`, `GET /categories/:slug` |
| Safety: no cycles, parent must be the same type, cannot delete a category that still has products or subcategories, soft delete frees the URL slug | |

### Products
| Feature | Endpoint(s) |
|---|---|
| Create with variants (weight/size, SKU, barcode, MRP, selling price, cost), add-ons, images in one request | `POST /admin/products` |
| Edit, enable/disable, soft delete (frees slug, SKUs and barcodes for reuse) | `PATCH /admin/products/:id`, `POST /admin/products/:id/toggle`, `DELETE /admin/products/:id` |
| Variants: add, edit, delete; exactly one default; never deletes the last; selling price ≤ MRP | `/admin/products/:id/variants[/:variantId]` |
| Price changes need the separate `products.price` permission and are audit-logged with before/after | |
| Add-ons with groups ("Extra toppings") and max quantity | `/admin/products/:id/addons[/:addonId]` |
| Images (max 15, one primary, ordering); deleting an image also deletes it from Cloudinary | `/admin/products/:id/images[/:imageId]` |
| Availability per branch: day-specific and every-day rules, time windows (incl. past midnight), "sold out until", daily limit | `PUT /admin/products/:id/availability` |
| Preparation time, advance-order hours (custom cakes), max quantity per order, diet type (veg/egg/non-veg), HSN code, GST rate, kitchen station (set from the category automatically) | |
| Admin list with search and filters, including inactive and offline products | `GET /admin/products` |

### Customer-facing catalogue
| Feature | Endpoint(s) |
|---|---|
| Product list: category (incl. subcategories), food/bakery, diet, price range, tag, featured, recommended, custom cakes; sort by popular, price, new, rating, name; pagination | `GET /products` |
| Search that tolerates typos ("zebra truffel gatteau" finds "Zebra Truffle Gateau") and matches tags and category names | `GET /products?q=` |
| Product detail: images, variants with discount %, add-ons, rating, live availability ("sold out", "outside hours"), cake options for custom cakes. Cost prices and storage keys are never shown publicly | `GET /products/:slug` |
| Home screen in one request: hero/strip/festival banners, food and bakery categories, featured, best sellers, popular, new arrivals (30 days), recommended, festival offers (public coupons). Cached in Redis and refreshed immediately on any catalogue edit | `GET /home` |
| Custom cake options grouped by type (flavour, weight, egg/eggless, shape, design) with prices | `GET /cake-options`, admin `/admin/cake-options[/:id]` |
| Banners with start/end dates | `GET /banners`, admin `/admin/banners[/:id]` |
| Reviews: only from customers whose order was delivered, one per order line, moderated before showing; product rating recalculated on approval/rejection; star distribution; names shown as "Asha V." | `GET/POST /products/:id/reviews`, `GET/PATCH /admin/reviews[/:id]` |

### Image uploads
* `POST /uploads/sign` returns a signed, single-file Cloudinary upload (JPEG/PNG/WebP, max 5 MB). The Cloudinary secret never leaves the server.
* Upload permissions depend on purpose: product images need `products.update`, banners `banners.manage`, etc.; customers can upload cake reference photos, review photos and avatars.
* Product images must come from our own Cloudinary folder, so nobody can attach images hosted elsewhere.

### Also closed from Phase 2
* Swagger now shows request body schemas (generated from the same zod schemas that validate requests) and query parameters for every endpoint.

## Tests run

| Suite | Result |
|---|---|
| API end-to-end (`apps/api`): 27 new catalogue tests + 61 from Phase 2 | 88 / 88 pass |
| Database integration (incl. the new migration from an empty database) | 21 / 21 pass |
| Shared rules (incl. 6 new availability tests: IST clock, time windows across midnight, day overrides, sold out) | 24 / 24 pass |
| Validation | 12 / 12 pass |
| Type check and production build | Pass |

## Pending

* **Cloudinary account.** Uploads return "not configured" until `CLOUDINARY_URL` is set; in development any https image URL is accepted.
* **Daily limits** are stored and shown to admins but enforced when orders are placed (Phase 5).
* **Recently viewed products and wishlist** belong to the customer apps (Phase 4).
* **Coupons admin** (needed for the "festival offers" rail) comes with checkout in Phase 5; the home feed already reads active public coupons.
* Image size is checked when signing; Cloudinary does not enforce it on signed uploads, so a server-side size check on the stored file is planned for the Phase 10 security pass.
