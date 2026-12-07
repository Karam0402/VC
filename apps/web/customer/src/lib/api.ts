"use client";
import { createApi } from "@erp/api-client";

/** Browser client: same-origin /api/v1 (proxied to the API), refresh token in an httpOnly cookie. */
export const api = createApi({ baseUrl: "/api/v1", platform: "WEB" });
