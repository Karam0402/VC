# apps/web/admin: admin, staff, POS and kitchen display (Next.js)

Built in **Phase 6** (admin dashboard), **Phase 7** (POS at `/pos`), **Phase 8** (inventory, production, KDS at `/kds`) and **Phase 9** (staff, reports).

Menus and routes are filtered by the signed-in user's permission codes (`@erp/shared-types` `PERMISSIONS`); the API enforces the same permissions independently. Installable as a PWA for counter PCs and kitchen tablets.
