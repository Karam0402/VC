"use client";
import { createApi } from "@erp/api-client";

const CART_KEY = "erp_cart_token";

/** Browser client: same-origin /api/v1 (proxied to the API), refresh token in an httpOnly cookie. */
export const api = createApi({
  baseUrl: "/api/v1",
  platform: "WEB",
  // A guest's cart is identified by an opaque token; it is merged into the account on sign-in.
  cartTokenStore: {
    get: () => (typeof window === "undefined" ? null : window.localStorage.getItem(CART_KEY)),
    set: (t) => {
      if (typeof window === "undefined") return;
      if (t) window.localStorage.setItem(CART_KEY, t);
      else window.localStorage.removeItem(CART_KEY);
    },
  },
});
